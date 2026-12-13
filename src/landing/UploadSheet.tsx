/**
 * 上传面板：点击选图 / 拖拽 / 粘贴进来的图片在这里压缩、预览、增删，再开始分析。
 */
import { useEffect, useRef, useState } from 'react';
import { MAX_IMAGES } from '../../shared/constants';
import { api, type HealthInfo } from '../lib/api';
import { ACCEPT_ATTR, kb, prepareImages, type PreparedImage } from '../lib/image';
import { Icon, Spinner } from '../components/ui';

export interface UploadSheetProps {
  open: boolean;
  /** 从首页拖拽 / 粘贴进来的文件，面板打开时自动加入 */
  pendingFiles: File[] | null;
  onClose: () => void;
  onFilesConsumed: () => void;
  onStart: (images: PreparedImage[], note: string, owner: string) => void;
  onSample: () => void;
}

export function UploadSheet({ open, pendingFiles, onClose, onFilesConsumed, onStart, onSample }: UploadSheetProps) {
  const [images, setImages] = useState<PreparedImage[]>([]);
  const [failed, setFailed] = useState<{ name: string; reason: string }[]>([]);
  const [note, setNote] = useState('');
  const [owner, setOwner] = useState('');
  const [preparing, setPreparing] = useState(0);
  const [health, setHealth] = useState<HealthInfo | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (open) api.health().then(setHealth).catch(() => {});
  }, [open]);

  const addFiles = async (files: File[]) => {
    if (!files.length) return;
    setPreparing((n) => n + files.length);
    const { ok, failed: bad } = await prepareImages(files);
    setPreparing((n) => n - files.length);
    setImages((prev) => [...prev, ...ok].slice(0, MAX_IMAGES));
    if (bad.length) setFailed((prev) => [...prev, ...bad].slice(-4));
  };

  // 从首页带进来的文件
  useEffect(() => {
    if (open && pendingFiles?.length) {
      addFiles(pendingFiles);
      onFilesConsumed();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, pendingFiles]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      window.removeEventListener('keydown', onKey);
      document.body.style.overflow = prev;
    };
  }, [open, onClose]);

  if (!open) return null;

  const room = MAX_IMAGES - images.length;
  const origBytes = images.reduce((a, im) => a + im.origBytes, 0);
  const outBytes = images.reduce((a, im) => a + im.outBytes, 0);
  const unconfigured = !!health && !health.configured && !health.mock;
  /** 服务端不调用模型，返回内置示例（没有 Key 的兜底，或 ANALYZE_MOCK=1） */
  const demo = !!health?.mock;
  const canStart = images.length > 0 && preparing === 0 && !unconfigured;

  return (
    <div
      className="sheet-backdrop"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="sheet" role="dialog" aria-modal="true" aria-label="上传年度截图">
        <header className="sheet-head">
          <div>
            <strong>把这一年的碎片都扔进来</strong>
            <span className="mono sheet-sub">不用分类，AI 会自动识别平台、归类并交叉比对</span>
          </div>
          <button type="button" className="btn btn-sm btn-icon" onClick={onClose} aria-label="关闭">
            {Icon.close}
          </button>
        </header>

        <input
          ref={inputRef}
          type="file"
          accept={ACCEPT_ATTR}
          multiple
          hidden
          onChange={(e) => {
            const files = Array.from(e.target.files ?? []);
            if (files.length) addFiles(files.slice(0, Math.max(0, room)));
            e.target.value = '';
          }}
        />

        <button
          type="button"
          className="sheet-drop"
          onClick={() => inputRef.current?.click()}
          onDragOver={(e) => e.preventDefault()}
          onDrop={(e) => {
            e.preventDefault();
            const files = Array.from(e.dataTransfer.files).filter((f) => f.type.startsWith('image/'));
            if (files.length) addFiles(files.slice(0, Math.max(0, room)));
          }}
        >
          <span className="sheet-drop-icon">{Icon.image}</span>
          <strong>{images.length ? '继续添加截图，或点击选择图片' : '拖到这里，或点击选择图片'}</strong>
          <span className="mono">也可以在页面任意位置直接 Ctrl / Cmd + V 粘贴截图</span>
        </button>

        {images.length > 0 && (
          <div className="sheet-wall" aria-label="已添加的图片">
            {images.map((im) => (
              <div className="thumb" key={im.id}>
                <img src={im.thumb} alt={im.name} />
                <button
                  type="button"
                  className="thumb-x"
                  aria-label={`移除 ${im.name}`}
                  onClick={() => setImages((prev) => prev.filter((x) => x.id !== im.id))}
                >
                  {Icon.close}
                </button>
                <span className="thumb-meta mono">
                  <span>{im.origWidth}×{im.origHeight}</span>
                  <span>{im.origBytes !== im.outBytes ? `${kb(im.origBytes)} → ${kb(im.outBytes)}` : `${kb(im.outBytes)} · 原样保留`}</span>
                </span>
              </div>
            ))}
            {preparing > 0 && (
              <div className="thumb thumb-busy" aria-label="正在压缩">
                <Spinner size={22} />
                <span className="mono">压缩中 {preparing}</span>
              </div>
            )}
          </div>
        )}

        <div className="sheet-stats mono">
          {images.length} / {MAX_IMAGES} 张
          {images.length > 0 && ` · 压缩前 ${kb(origBytes)}${origBytes !== outBytes ? ` → 压缩后 ${kb(outBytes)}` : ''}`}
          {room <= 0 && ' · 已达上限'}
        </div>

        {failed.length > 0 && (
          <ul className="sheet-failed">
            {failed.map((f, i) => (
              <li key={i}>
                {Icon.alert}
                <span>{f.name}：{f.reason}</span>
              </li>
            ))}
          </ul>
        )}

        <div className="sheet-fields">
          <label className="field">
            <span className="field-label mono">补充一句文字经历（可选）</span>
            <textarea
              rows={2}
              maxLength={300}
              placeholder="截图之外的事：今年换了城市、开始做视频、立过什么 Flag……写一句就行"
              value={note}
              onChange={(e) => setNote(e.target.value)}
            />
          </label>
          <label className="field">
            <span className="field-label mono">署名（可选，显示在每页页眉）</span>
            <input maxLength={24} placeholder="比如：大老湿" value={owner} onChange={(e) => setOwner(e.target.value)} />
          </label>
        </div>

        {unconfigured && (
          <p className="sheet-warn" role="alert">
            {Icon.alert}
            <span>
              这台服务还没有配置智谱 API Key，暂时无法分析你的截图。站长在服务端 <code>.env</code> 里设置 <code>ZHIPU_API_KEY</code> 并重启即可。
            </span>
          </p>
        )}

        {demo && (
          <p className="sheet-warn" role="status">
            {Icon.info}
            <span>
              {health?.configured ? '当前是离线演示模式：' : '这台服务还没有配置智谱 API Key，当前是离线演示：'}
              不会读取你的截图，「开始生成」返回的是内置示例数据，不是你的年度分析。
              {!health?.configured && (
                <>
                  {' '}
                  站长在服务端 <code>.env</code> 里设置 <code>ZHIPU_API_KEY</code> 并重启后即可真实分析。
                </>
              )}
            </span>
          </p>
        )}

        <footer className="sheet-foot">
          <span className="mono sheet-privacy">{Icon.lock} 图片只在浏览器压缩后发给服务端调用模型，服务端不做持久化存储</span>
          <button type="button" className="btn" onClick={onClose}>
            取消
          </button>
          {unconfigured ? (
            <button type="button" className="btn btn-primary" onClick={onSample}>
              先看示例
            </button>
          ) : (
            <button
              type="button"
              className="btn btn-primary"
              disabled={!canStart}
              onClick={() => onStart(images, note.trim(), owner.trim() || '我')}
            >
              {preparing > 0 ? <Spinner size={16} /> : Icon.upload}
              开始生成
              <span className="btn-aside mono">{demo ? '离线演示 · 约 10 秒' : '约 1—3 分钟'}</span>
            </button>
          )}
        </footer>
      </div>
    </div>
  );
}
