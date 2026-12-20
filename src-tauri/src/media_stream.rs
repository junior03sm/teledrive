//! `tdstream://` — progressive media playback straight from the preview cache.
//!
//! The download pipeline appends plaintext to a hidden `.<name>.part` file next to the final
//! preview-cache path and atomically renames it once the download completes. This protocol
//! answers HTTP range requests from whichever of the two files exists and, when the player asks
//! for bytes that have not been written yet, waits (asynchronously, never blocking the UI) until
//! the download reaches them. A `<video>` can therefore start playing after the first few
//! megabytes instead of after the whole file has been downloaded.
//!
//! Behaviour worth knowing:
//! - MP4 files whose `moov` atom is at the end make the player ask for the tail first; the
//!   request simply waits until the download gets there, which is exactly today's behaviour.
//! - Seeking far past the download frontier asks the frontend (via the `tdstream-need` event) to
//!   start a second download at the requested offset into a hidden
//!   `.<name>.gap-<start>.part` file. Requests are served from whichever file covers the offset,
//!   so the player jumps instead of waiting for the sequential download to catch up. Small
//!   forward seeks simply wait for the main download.
//! - Only files inside the preview cache can be served (the name is sanitised exactly like
//!   `get_preview_cache_path`), and only with a `video/*` or `audio/*` content type.

use std::io::{Read, Seek, SeekFrom};
use std::path::{Path, PathBuf};
use std::time::{Duration, Instant};

use tauri::http::{header, Request, Response, StatusCode};
use tauri::{AppHandle, Emitter};

use super::{preview_cache_root, sanitize_preview_cache_filename, temp_sibling};

/// Upper bound for a single response body. The player just asks again for the rest.
const MAX_RESPONSE_BYTES: u64 = 2 * 1024 * 1024;
/// How often a waiting request re-checks how far the download has come.
const POLL_INTERVAL: Duration = Duration::from_millis(50);
/// How long a request may wait without the download producing a single new byte.
const STALL_TIMEOUT: Duration = Duration::from_secs(60);
/// How long to wait for the download to create its first file.
const FILE_APPEAR_TIMEOUT: Duration = Duration::from_secs(45);
/// Consecutive polls with neither file present before concluding the download was cancelled
/// (the small grace period covers the instant between `.part` and the final rename).
const MISSING_POLLS_BEFORE_ABORT: u32 = 6;
/// A request this far beyond the main download frontier is worth a dedicated range download.
const SEEK_AHEAD_THRESHOLD: u64 = 4 * 1024 * 1024;
/// While a request stays unserved, the "need" event is repeated at this interval (the frontend
/// ignores repeats that an active range download already covers).
const NEED_REPEAT: Duration = Duration::from_secs(4);
/// Event telling the frontend that playback needs bytes starting at `start`.
const NEED_EVENT: &str = "tdstream-need";

/// A contiguous run of downloaded bytes: file bytes `[0, len)` are media bytes `[base, base + len)`.
#[derive(Debug, Clone, PartialEq, Eq)]
struct Source {
    path: PathBuf,
    base: u64,
    len: u64,
}

impl Source {
    fn end(&self) -> u64 {
        self.base + self.len
    }
}

/// The source that already holds byte `pos` and reaches furthest (so one read returns the most).
fn pick_source(sources: &[Source], pos: u64) -> Option<&Source> {
    sources
        .iter()
        .filter(|s| s.base <= pos && pos < s.end())
        .max_by_key(|s| s.end())
}

/// Parses `.<final_name>.gap-<start>.part` and returns `<start>`.
fn gap_start_from_name(name: &str, final_name: &str) -> Option<u64> {
    let rest = name
        .strip_prefix('.')?
        .strip_prefix(final_name)?
        .strip_prefix(".gap-")?;
    let digits = rest.strip_suffix(".part")?;
    if digits.is_empty() || !digits.bytes().all(|b| b.is_ascii_digit()) {
        return None;
    }
    digits.parse().ok()
}

/// In-progress range downloads for `final_name` found in the preview cache directory.
fn scan_gap_sources(root: &Path, final_name: &str) -> Vec<Source> {
    let Ok(entries) = std::fs::read_dir(root) else {
        return Vec::new();
    };
    let mut out = Vec::new();
    for entry in entries.flatten() {
        let name = entry.file_name();
        let Some(name) = name.to_str() else { continue };
        let Some(base) = gap_start_from_name(name, final_name) else {
            continue;
        };
        if let Ok(meta) = entry.metadata() {
            if meta.is_file() && meta.len() > 0 {
                out.push(Source {
                    path: entry.path(),
                    base,
                    len: meta.len(),
                });
            }
        }
    }
    out
}

/// Serves one `tdstream://` request. Never panics; every failure becomes an HTTP error.
pub(crate) async fn handle(app: AppHandle, request: Request<Vec<u8>>) -> Response<Vec<u8>> {
    let uri = request.uri();

    let Some(raw_name) = percent_decode(uri.path().trim_start_matches('/')) else {
        return plain_response(StatusCode::BAD_REQUEST, "bad path");
    };
    let total = query_param(uri.query(), "size")
        .and_then(|v| v.parse::<u64>().ok())
        .unwrap_or(0);
    if total == 0 {
        return plain_response(StatusCode::BAD_REQUEST, "missing size");
    }
    let mime = safe_mime(query_param(uri.query(), "mime"));

    let range_header = request
        .headers()
        .get(header::RANGE)
        .and_then(|v| v.to_str().ok())
        .map(str::to_owned);
    let Ok((start, end)) = parse_range(range_header.as_deref(), total) else {
        return range_not_satisfiable(total);
    };

    let root = match preview_cache_root(&app) {
        Ok(root) => root,
        Err(e) => return plain_response(StatusCode::INTERNAL_SERVER_ERROR, &e),
    };
    let final_path = root.join(sanitize_preview_cache_filename(&raw_name));
    let Ok(part_path) = temp_sibling(&final_path, "part") else {
        return plain_response(StatusCode::BAD_REQUEST, "bad name");
    };

    let final_name = final_path
        .file_name()
        .and_then(|n| n.to_str())
        .unwrap_or_default()
        .to_owned();

    let want_len = (end - start + 1).min(MAX_RESPONSE_BYTES);
    let started = Instant::now();
    let mut last_progress = Instant::now();
    let mut last_need: Option<Instant> = None;
    let mut best_seen: u64 = 0;
    let mut file_seen = false;
    let mut missing_polls: u32 = 0;

    loop {
        // A finished download is served directly; otherwise read from the growing `.part`.
        let mut sources: Vec<Source> = Vec::new();
        match std::fs::metadata(&final_path) {
            Ok(m) if m.is_file() && m.len() == total => sources.push(Source {
                path: final_path.clone(),
                base: 0,
                len: total,
            }),
            _ => {
                if let Ok(m) = std::fs::metadata(&part_path) {
                    if m.is_file() {
                        sources.push(Source {
                            path: part_path.clone(),
                            base: 0,
                            len: m.len(),
                        });
                    }
                }
            }
        }
        let main_len = sources.first().map(|s| s.len).unwrap_or(0);
        if pick_source(&sources, start).is_none() {
            sources.extend(scan_gap_sources(&root, &final_name));
        }

        if sources.is_empty() {
            missing_polls += 1;
            if file_seen && missing_polls >= MISSING_POLLS_BEFORE_ABORT {
                return plain_response(StatusCode::NOT_FOUND, "download aborted");
            }
            if !file_seen && started.elapsed() > FILE_APPEAR_TIMEOUT {
                return plain_response(StatusCode::NOT_FOUND, "download not started");
            }
        } else {
            file_seen = true;
            missing_polls = 0;
            let progress: u64 = sources.iter().map(|s| s.len).sum();
            if progress > best_seen {
                best_seen = progress;
                last_progress = Instant::now();
            }
            if let Some(source) = pick_source(&sources, start).cloned() {
                let stop = (start + want_len).min(source.end()); // exclusive
                let offset = start - source.base;
                let len = (stop - start) as usize;
                let path = source.path;
                let read =
                    tauri::async_runtime::spawn_blocking(move || read_range(&path, offset, len))
                        .await;
                if let Ok(Ok(body)) = read {
                    let last = start + body.len() as u64 - 1;
                    return partial_response(body, start, last, total, &mime);
                }
                // The file was renamed or rewritten under us: fall through and retry.
            } else if start >= main_len.saturating_add(SEEK_AHEAD_THRESHOLD)
                && last_need.map_or(true, |t| t.elapsed() >= NEED_REPEAT)
            {
                last_need = Some(Instant::now());
                let _ = app.emit(
                    NEED_EVENT,
                    serde_json::json!({ "name": raw_name, "start": start }),
                );
            }
        }

        if file_seen && last_progress.elapsed() > STALL_TIMEOUT {
            return plain_response(StatusCode::GATEWAY_TIMEOUT, "download stalled");
        }
        tokio::time::sleep(POLL_INTERVAL).await;
    }
}

fn read_range(path: &Path, start: u64, len: usize) -> std::io::Result<Vec<u8>> {
    let mut file = std::fs::File::open(path)?;
    file.seek(SeekFrom::Start(start))?;
    let mut buf = vec![0u8; len];
    file.read_exact(&mut buf)?;
    Ok(buf)
}

/// Parses a `Range` header into an inclusive `(start, end)` clamped to `total` (`total > 0`).
/// A missing or malformed header means "the whole resource"; an unsatisfiable one is `Err`.
fn parse_range(value: Option<&str>, total: u64) -> Result<(u64, u64), ()> {
    let full = (0, total - 1);
    let Some(value) = value else {
        return Ok(full);
    };
    let Some(spec) = value.trim().strip_prefix("bytes=") else {
        return Ok(full);
    };
    let spec = spec.split(',').next().unwrap_or("").trim();
    let Some((first, last)) = spec.split_once('-') else {
        return Ok(full);
    };
    let (first, last) = (first.trim(), last.trim());

    if first.is_empty() {
        // Suffix range: the final `last` bytes.
        let Ok(n) = last.parse::<u64>() else {
            return Ok(full);
        };
        if n == 0 {
            return Err(());
        }
        return Ok((total.saturating_sub(n), total - 1));
    }

    let Ok(start) = first.parse::<u64>() else {
        return Ok(full);
    };
    if start >= total {
        return Err(());
    }
    let end = if last.is_empty() {
        total - 1
    } else {
        last.parse::<u64>().map(|e| e.min(total - 1)).unwrap_or(total - 1)
    };
    if end < start {
        return Err(());
    }
    Ok((start, end))
}

fn percent_decode(input: &str) -> Option<String> {
    let bytes = input.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut i = 0;
    while i < bytes.len() {
        if bytes[i] == b'%' {
            let hex = input.get(i + 1..i + 3)?;
            out.push(u8::from_str_radix(hex, 16).ok()?);
            i += 3;
        } else {
            out.push(bytes[i]);
            i += 1;
        }
    }
    String::from_utf8(out).ok()
}

fn query_param(query: Option<&str>, key: &str) -> Option<String> {
    query?.split('&').find_map(|pair| {
        let (k, v) = pair.split_once('=')?;
        if k == key {
            percent_decode(v)
        } else {
            None
        }
    })
}

/// Only `video/*` and `audio/*` content types are ever sent back (never e.g. `text/html`).
fn safe_mime(raw: Option<String>) -> String {
    match raw {
        Some(m)
            if m.len() <= 64
                && (m.starts_with("video/") || m.starts_with("audio/"))
                && m
                    .chars()
                    .all(|c| c.is_ascii_alphanumeric() || matches!(c, '/' | '+' | '.' | '-')) =>
        {
            m
        }
        _ => "video/mp4".to_string(),
    }
}

fn partial_response(
    body: Vec<u8>,
    start: u64,
    end: u64,
    total: u64,
    mime: &str,
) -> Response<Vec<u8>> {
    Response::builder()
        .status(StatusCode::PARTIAL_CONTENT)
        .header(header::CONTENT_TYPE, mime)
        .header(header::ACCEPT_RANGES, "bytes")
        .header(header::CONTENT_RANGE, format!("bytes {start}-{end}/{total}"))
        .header(header::CONTENT_LENGTH, body.len().to_string())
        .header(header::CACHE_CONTROL, "no-store")
        .header(header::ACCESS_CONTROL_ALLOW_ORIGIN, "*")
        .body(body)
        .unwrap_or_else(|_| Response::new(Vec::new()))
}

fn range_not_satisfiable(total: u64) -> Response<Vec<u8>> {
    Response::builder()
        .status(StatusCode::RANGE_NOT_SATISFIABLE)
        .header(header::CONTENT_RANGE, format!("bytes */{total}"))
        .header(header::CACHE_CONTROL, "no-store")
        .body(Vec::new())
        .unwrap_or_else(|_| Response::new(Vec::new()))
}

fn plain_response(status: StatusCode, message: &str) -> Response<Vec<u8>> {
    Response::builder()
        .status(status)
        .header(header::CONTENT_TYPE, "text/plain; charset=utf-8")
        .header(header::CACHE_CONTROL, "no-store")
        .body(message.as_bytes().to_vec())
        .unwrap_or_else(|_| Response::new(Vec::new()))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_open_ended_and_bounded_ranges() {
        assert_eq!(parse_range(Some("bytes=0-"), 1000), Ok((0, 999)));
        assert_eq!(parse_range(Some("bytes=100-199"), 1000), Ok((100, 199)));
        assert_eq!(parse_range(Some("bytes=900-5000"), 1000), Ok((900, 999)));
    }

    #[test]
    fn parses_suffix_ranges() {
        assert_eq!(parse_range(Some("bytes=-100"), 1000), Ok((900, 999)));
        assert_eq!(parse_range(Some("bytes=-5000"), 1000), Ok((0, 999)));
        assert_eq!(parse_range(Some("bytes=-0"), 1000), Err(()));
    }

    #[test]
    fn missing_or_malformed_range_means_whole_resource() {
        assert_eq!(parse_range(None, 1000), Ok((0, 999)));
        assert_eq!(parse_range(Some("items=0-1"), 1000), Ok((0, 999)));
        assert_eq!(parse_range(Some("bytes=abc-"), 1000), Ok((0, 999)));
    }

    #[test]
    fn rejects_unsatisfiable_ranges() {
        assert_eq!(parse_range(Some("bytes=1000-"), 1000), Err(()));
        assert_eq!(parse_range(Some("bytes=500-100"), 1000), Err(()));
    }

    #[test]
    fn first_of_several_ranges_wins() {
        assert_eq!(parse_range(Some("bytes=0-9, 20-29"), 1000), Ok((0, 9)));
    }

    #[test]
    fn percent_decoding_handles_utf8_and_rejects_garbage() {
        assert_eq!(percent_decode("12_v%C3%ADdeo%20a.mp4").as_deref(), Some("12_vídeo a.mp4"));
        assert_eq!(percent_decode("100%"), None);
        assert_eq!(percent_decode("%zz"), None);
    }

    #[test]
    fn reads_query_parameters() {
        let q = Some("size=42&mime=video%2Fmp4");
        assert_eq!(query_param(q, "size").as_deref(), Some("42"));
        assert_eq!(query_param(q, "mime").as_deref(), Some("video/mp4"));
        assert_eq!(query_param(q, "other"), None);
        assert_eq!(query_param(None, "size"), None);
    }

    #[test]
    fn only_media_mime_types_are_echoed() {
        assert_eq!(safe_mime(Some("video/webm".into())), "video/webm");
        assert_eq!(safe_mime(Some("audio/mp4".into())), "audio/mp4");
        assert_eq!(safe_mime(Some("text/html".into())), "video/mp4");
        assert_eq!(safe_mime(Some("video/mp4\r\nX: y".into())), "video/mp4");
        assert_eq!(safe_mime(None), "video/mp4");
    }

    fn src(name: &str, base: u64, len: u64) -> Source {
        Source { path: PathBuf::from(name), base, len }
    }

    #[test]
    fn picks_the_source_that_holds_the_offset() {
        let sources = vec![src("main", 0, 1000), src("gap", 5000, 300)];
        assert_eq!(pick_source(&sources, 0).map(|s| s.path.clone()), Some(PathBuf::from("main")));
        assert_eq!(pick_source(&sources, 999).map(|s| s.path.clone()), Some(PathBuf::from("main")));
        assert!(pick_source(&sources, 1000).is_none());
        assert_eq!(pick_source(&sources, 5100).map(|s| s.path.clone()), Some(PathBuf::from("gap")));
        assert!(pick_source(&sources, 5300).is_none());
    }

    #[test]
    fn overlapping_sources_prefer_the_one_reaching_furthest() {
        let sources = vec![src("main", 0, 6000), src("gap", 5000, 3000)];
        assert_eq!(pick_source(&sources, 5500).map(|s| s.path.clone()), Some(PathBuf::from("gap")));
        assert_eq!(pick_source(&sources, 100).map(|s| s.path.clone()), Some(PathBuf::from("main")));
    }

    #[test]
    fn parses_gap_file_names() {
        assert_eq!(gap_start_from_name(".12_a.mp4.gap-5242880.part", "12_a.mp4"), Some(5242880));
        assert_eq!(gap_start_from_name(".12_a.mp4.gap-0.part", "12_a.mp4"), Some(0));
        assert_eq!(gap_start_from_name(".12_a.mp4.part", "12_a.mp4"), None);
        assert_eq!(gap_start_from_name(".12_a.mp4.gap-.part", "12_a.mp4"), None);
        assert_eq!(gap_start_from_name(".12_a.mp4.gap-12x.part", "12_a.mp4"), None);
        assert_eq!(gap_start_from_name(".12_a.mp4.gap-5.part", "12_b.mp4"), None);
        assert_eq!(gap_start_from_name("12_a.mp4.gap-5.part", "12_a.mp4"), None);
    }

    #[test]
    fn scans_only_this_files_gap_downloads() {
        let dir = std::env::temp_dir().join(format!("td-media-gaps-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        std::fs::write(dir.join(".v.mp4.gap-100.part"), vec![1u8; 10]).unwrap();
        std::fs::write(dir.join(".v.mp4.gap-900.part"), vec![1u8; 20]).unwrap();
        std::fs::write(dir.join(".v.mp4.gap-5.part"), Vec::<u8>::new()).unwrap(); // empty: ignored
        std::fs::write(dir.join(".w.mp4.gap-100.part"), vec![1u8; 10]).unwrap();
        std::fs::write(dir.join(".v.mp4.part"), vec![1u8; 10]).unwrap();
        let mut found = scan_gap_sources(&dir, "v.mp4");
        found.sort_by_key(|s| s.base);
        assert_eq!(found.iter().map(|s| (s.base, s.len)).collect::<Vec<_>>(), vec![(100, 10), (900, 20)]);
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn reads_an_arbitrary_slice_of_a_file() {
        let dir = std::env::temp_dir().join(format!("td-media-stream-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let path = dir.join("sample.bin");
        std::fs::write(&path, (0u8..=255).collect::<Vec<_>>()).unwrap();
        assert_eq!(read_range(&path, 10, 4).unwrap(), vec![10, 11, 12, 13]);
        assert!(read_range(&path, 250, 100).is_err());
        let _ = std::fs::remove_dir_all(&dir);
    }
}
