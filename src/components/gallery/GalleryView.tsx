import { memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Image as ImageIcon, Images, Loader2, Play } from "lucide-react";
import { useFileStore } from "@/stores/fileStore";
import type { TeleFile } from "@/lib/types";
import {
  buildGalleryGroups,
  countGalleryItems,
  galleryMediaKind,
  takeGalleryItems,
  type GalleryFilter,
} from "@/lib/files/galleryGroups";
import {
  getCachedThumbnailUrl,
  invalidateThumbnailCache,
  requestFileThumbnails,
} from "@/lib/files/thumbnails";

const INITIAL_RENDER = 120;
const RENDER_STEP = 120;
const FILTERS: GalleryFilter[] = ["all", "photos", "videos"];

interface GalleryTileProps {
  file: TeleFile;
  thumbSrc?: string;
  onOpen: (file: TeleFile) => void;
  onThumbError: (file: TeleFile, badSrc: string) => void;
}

const GalleryTile = memo(function GalleryTile({ file, thumbSrc, onOpen, onThumbError }: GalleryTileProps) {
  const isVideo = galleryMediaKind(file) === "video";
  return (
    <button
      type="button"
      onClick={() => onOpen(file)}
      aria-label={file.name}
      title={file.name}
      className="group relative aspect-square overflow-hidden bg-muted/60 focus:outline-none focus-visible:ring-2 focus-visible:ring-primary"
    >
      {thumbSrc ? (
        <img
          src={thumbSrc}
          alt=""
          loading="lazy"
          decoding="async"
          draggable={false}
          onError={() => onThumbError(file, thumbSrc)}
          className="h-full w-full object-cover transition-transform duration-200 group-hover:scale-105"
        />
      ) : (
        <div className="flex h-full w-full flex-col items-center justify-center gap-1.5 px-1.5 text-muted-foreground/70">
          {isVideo ? <Play className="h-6 w-6 shrink-0" /> : <ImageIcon className="h-6 w-6 shrink-0" />}
          <span className="line-clamp-3 w-full break-all text-center text-[10px] leading-tight">
            {file.name}
          </span>
        </div>
      )}
      {isVideo && thumbSrc && (
        <span className="absolute bottom-1 left-1 flex h-5 w-5 items-center justify-center rounded-full bg-black/60 text-white">
          <Play className="h-3 w-3 fill-current" />
        </span>
      )}
    </button>
  );
});

export function GalleryView() {
  const { t, i18n } = useTranslation("drive");
  const files = useFileStore((state) => state.files);
  const isLoading = useFileStore((state) => state.isLoading);
  const bootstrapComplete = useFileStore((state) => state.bootstrapComplete);

  const [filter, setFilter] = useState<GalleryFilter>("all");
  const [renderLimit, setRenderLimit] = useState(INITIAL_RENDER);
  const [thumbUrls, setThumbUrls] = useState<Record<string, string>>({});
  const [failedThumbSrcs, setFailedThumbSrcs] = useState<Record<string, string>>({});

  const scrollRef = useRef<HTMLDivElement | null>(null);
  const sentinelRef = useRef<HTMLDivElement | null>(null);

  const groups = useMemo(
    () => buildGalleryGroups(files, { filter, locale: i18n.language }),
    [files, filter, i18n.language]
  );
  const total = useMemo(() => countGalleryItems(groups), [groups]);
  const visibleGroups = useMemo(() => takeGalleryItems(groups, renderLimit), [groups, renderLimit]);
  const visibleFiles = useMemo(() => visibleGroups.flatMap((group) => group.items), [visibleGroups]);

  // Back to the top (and a small first page) when the filter changes.
  useEffect(() => {
    setRenderLimit(INITIAL_RENDER);
    scrollRef.current?.scrollTo({ top: 0 });
  }, [filter]);

  // Grow the rendered window as the sentinel nears the viewport.
  const hasMore = renderLimit < total;
  useEffect(() => {
    const sentinel = sentinelRef.current;
    const root = scrollRef.current;
    if (!hasMore || !sentinel || typeof IntersectionObserver === "undefined") return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          setRenderLimit((current) => current + RENDER_STEP);
        }
      },
      { root, rootMargin: "800px 0px" }
    );
    observer.observe(sentinel);
    return () => observer.disconnect();
  }, [hasMore, renderLimit]);

  // Resolve thumbnails for what is on screen; commits are batched to avoid re-rendering the whole grid per tile.
  useEffect(() => {
    if (visibleFiles.length === 0) return;
    const pending = new Map<string, string>();
    let timer: ReturnType<typeof setTimeout> | null = null;

    const flush = () => {
      timer = null;
      if (pending.size === 0) return;
      const entries = Array.from(pending.entries());
      pending.clear();
      setThumbUrls((prev) => {
        if (entries.every(([id, url]) => prev[id] === url)) return prev;
        const next = { ...prev };
        for (const [id, url] of entries) next[id] = url;
        return next;
      });
    };

    const cancel = requestFileThumbnails(visibleFiles, (fileId, url) => {
      pending.set(fileId, url);
      if (!timer) timer = setTimeout(flush, 50);
    });

    return () => {
      if (timer) clearTimeout(timer);
      cancel();
    };
  }, [visibleFiles]);

  const handleOpen = useCallback((file: TeleFile) => {
    window.dispatchEvent(new CustomEvent("teledrive-preview-file", { detail: file }));
  }, []);

  const handleThumbError = useCallback((file: TeleFile, badSrc: string) => {
    invalidateThumbnailCache(file);
    setFailedThumbSrcs((prev) => (prev[file.id] === badSrc ? prev : { ...prev, [file.id]: badSrc }));
    setThumbUrls((prev) => {
      if (!prev[file.id]) return prev;
      const next = { ...prev };
      delete next[file.id];
      return next;
    });
  }, []);

  const loading = isLoading || !bootstrapComplete;

  return (
    <div className="flex flex-col h-full min-w-0 overflow-x-clip px-3.5 pt-2.5 pb-3 md:p-5 space-y-3.5">
      <div className="flex items-center gap-2 overflow-x-auto" role="tablist" aria-label={t("nav.gallery")}>
        {FILTERS.map((value) => (
          <button
            key={value}
            type="button"
            role="tab"
            aria-selected={filter === value}
            onClick={() => setFilter(value)}
            className={`shrink-0 rounded-full px-3.5 py-1.5 text-sm font-medium transition-colors ${
              filter === value
                ? "bg-primary text-primary-foreground"
                : "bg-muted text-muted-foreground hover:text-foreground"
            }`}
          >
            {t(`gallery.filter.${value}`)}
          </button>
        ))}
      </div>

      <div ref={scrollRef} className="flex-1 overflow-y-auto overflow-x-hidden min-h-0 select-none pb-20 md:pb-2">
        {loading && total === 0 ? (
          <div className="flex h-full items-center justify-center text-muted-foreground">
            <Loader2 className="h-6 w-6 animate-spin" />
          </div>
        ) : total === 0 ? (
          <div className="flex h-full flex-col items-center justify-center gap-2 px-6 text-center text-muted-foreground">
            <Images className="h-10 w-10 opacity-60" />
            <p className="text-base font-medium text-foreground">{t("gallery.empty.title")}</p>
            <p className="max-w-sm text-sm">{t("gallery.empty.description")}</p>
          </div>
        ) : (
          <>
            {visibleGroups.map((group) => (
              <section key={group.key} className="mb-4">
                <h2 className="sticky top-0 z-10 bg-background/90 px-0.5 py-1.5 text-sm font-semibold backdrop-blur">
                  {group.label}
                </h2>
                <div className="grid grid-cols-3 gap-0.5 sm:grid-cols-4 md:grid-cols-5 lg:grid-cols-6 xl:grid-cols-7">
                  {group.items.map((file) => {
                    const raw = file.thumbnailUrl || thumbUrls[file.id] || getCachedThumbnailUrl(file);
                    const thumbSrc = raw && failedThumbSrcs[file.id] !== raw ? raw : undefined;
                    return (
                      <GalleryTile
                        key={file.id}
                        file={file}
                        thumbSrc={thumbSrc}
                        onOpen={handleOpen}
                        onThumbError={handleThumbError}
                      />
                    );
                  })}
                </div>
              </section>
            ))}
            {hasMore && <div ref={sentinelRef} className="h-10" aria-hidden="true" />}
          </>
        )}
      </div>
    </div>
  );
}

export default GalleryView;
