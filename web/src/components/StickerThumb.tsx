import { useEffect, useState, type CSSProperties } from 'react';
import { stickerMediaUrl } from '../api';

export interface StickerThumbProps {
  documentId?: string | number | null;
  emoji?: string;
  size?: number;
  accountIndex?: number | null;
  /** 是否使用静态首帧缩略图（默认 true）；false 时直接加载原始文件（仅 webp 适合 <img>） */
  thumb?: boolean;
  className?: string;
  style?: CSSProperties;
}

/** 记录已确认加载失败的 URL，避免同一次会话内对同一贴纸重复请求 */
const failedStickerUrls = new Set<string>();

/** 贴纸 / Emoji 预览：显示服务端经 download_sticker 导出的静态缩略图，加载中或失败时回退到 emoji 占位 */
export function StickerThumb({ documentId, emoji, size = 44, accountIndex, thumb = true, className, style }: StickerThumbProps) {
  const id = documentId === null || documentId === undefined ? '' : String(documentId).trim();
  const src = id ? stickerMediaUrl(id, { accountIndex, thumb }) : '';
  const [loaded, setLoaded] = useState(false);
  const [failed, setFailed] = useState(() => (src ? failedStickerUrls.has(src) : false));

  useEffect(() => {
    setLoaded(false);
    setFailed(src ? failedStickerUrls.has(src) : false);
  }, [src]);

  const boxStyle: CSSProperties = {
    position: 'relative',
    width: size,
    height: size,
    flex: '0 0 auto',
    display: 'inline-flex',
    alignItems: 'center',
    justifyContent: 'center',
    fontSize: Math.max(16, Math.round(size * 0.55)),
    lineHeight: 1,
    overflow: 'hidden',
    ...style,
  };

  return (
    <span
      className={`sticker-thumb${className ? ` ${className}` : ''}`}
      style={boxStyle}
      title={id ? `document_id: ${id}` : undefined}
    >
      {!src || failed ? (
        <span aria-hidden>{emoji || '🙂'}</span>
      ) : (
        <>
          {!loaded && (
            <span
              aria-hidden
              style={{
                position: 'absolute',
                inset: 0,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                opacity: 0.35,
              }}
            >
              {emoji || '🙂'}
            </span>
          )}
          <img
            src={src}
            alt={emoji || ''}
            loading="lazy"
            draggable={false}
            style={{ position: 'relative', width: '100%', height: '100%', objectFit: 'contain', opacity: loaded ? 1 : 0 }}
            onLoad={() => setLoaded(true)}
            onError={() => {
              failedStickerUrls.add(src);
              setFailed(true);
            }}
          />
        </>
      )}
    </span>
  );
}
