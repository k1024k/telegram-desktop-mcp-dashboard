import { useEffect, useState, type CSSProperties } from 'react';
import { avatarUrl } from '../api';
import { chatAvatarClass, initials } from '../utils';

export interface ChatAvatarProps {
  chatId?: string;
  title?: string;
  type?: string;
  accountIndex?: number | null;
  /** 正方形边长（px）；不传时使用默认 40px 样式 */
  size?: number;
  className?: string;
  /** 版本号（如 photo_id）；变化时重新请求头像 */
  version?: string | number;
  style?: CSSProperties;
}

/** 记录已确认无头像（404）的 URL，避免同一次会话内对同一会话/发送者重复请求 */
const failedAvatarUrls = new Set<string>();

/** 会话/群头像：优先显示真实头像（后端缓存或经控制通道动态拉取），加载中或失败时显示首字母占位 */
export function ChatAvatar({ chatId, title, type, accountIndex, size, className, version, style }: ChatAvatarProps) {
  const src = chatId ? avatarUrl(chatId, { accountIndex, version }) : '';
  const [loaded, setLoaded] = useState(false);
  const [failed, setFailed] = useState(() => (src ? failedAvatarUrls.has(src) : false));

  useEffect(() => {
    setLoaded(false);
    setFailed(src ? failedAvatarUrls.has(src) : false);
  }, [src]);

  const mergedStyle: CSSProperties = size
    ? { width: size, height: size, fontSize: Math.max(12, Math.round(size * 0.4)), ...style }
    : { ...style };

  return (
    <div className={`chat-avatar ${chatAvatarClass(type)}${className ? ` ${className}` : ''}`} style={mergedStyle}>
      {initials(title)}
      {src && !failed && (
        <img
          src={src}
          alt=""
          loading="lazy"
          draggable={false}
          className={loaded ? 'loaded' : ''}
          onLoad={() => setLoaded(true)}
          onError={() => {
            failedAvatarUrls.add(src);
            setFailed(true);
          }}
        />
      )}
    </div>
  );
}
