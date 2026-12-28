import { useEffect, useState } from 'react';
import { ArrowUpRight, Download, LoaderCircle, RefreshCw } from 'lucide-react';
import type { UpdateState } from '../../../../shared/updates';

const releases = 'https://github.com/dlz666/Chatbase/releases/latest';
const desktop = window.chatbaseDesktop;
const updater = desktop?.updates;

export function UpdateSettings({ bridgeVersion }: { bridgeVersion: string | null }) {
  const [state, setState] = useState<UpdateState>();
  const [error, setError] = useState('');
  useEffect(() => {
    if (!updater) return;
    let active = true;
    const unsubscribe = updater.subscribe(setState);
    updater.get().then((data) => { if (active) setState((prev) => prev ?? data); })
      .catch(() => setError('无法获取客户端版本，请重新启动 Chatbase'));
    return () => { active = false; unsubscribe(); };
  }, []);
  async function run(action: 'check' | 'install') {
    setError('');
    try { await updater?.run(action); }
    catch { setError('更新服务不可用，请重启后再试'); }
  }
  const checking = state?.phase === 'checking';
  const installing = state?.phase === 'installing';
  const downloading = state?.phase === 'downloading';
  const busy = checking || installing || downloading;
  const showInstall = state?.available && state.supported && !busy;
  return <div className="space-y-5">
    <div className="flex flex-wrap gap-3 items-center">
      <img src="/favicon.svg" alt="" className="size-11 rounded-xl"/>
      <div className="flex-1">
        <h3 className="font-semibold text-[16px]">Chatbase</h3>
        <div className="text-xs text-[var(--text-secondary)]">{state ? '当前版本 v' + state.current : desktop ? '桌面版' : '网页版'}</div>
      </div>
      {updater && <button type="button" className="settings-control flex gap-1.5 items-center disabled:opacity-50"
        disabled={!state || busy} onClick={() => run('check')}>
        {checking ? <LoaderCircle size={14} className="animate-spin" /> : <RefreshCw size={14} />}
        {checking ? '检查中…' : '检查更新'}
      </button>}
    </div>
    <div className="space-y-3">
      <div role="status" className={error || state?.phase === 'error' ? 'text-red-500' : ''}>
        {error || (downloading ? '正在下载 v' + state.latest + ' · ' + state.progress + '%' :
          state?.message || (checking ? '正在读取 GitHub Release…' : '从 GitHub 获取最新正式版。'))}
      </div>
      {downloading && <progress value={state?.progress ?? 0} max={100} className="w-full h-2 accent-[var(--accent-line)]" />}
      {showInstall && <>
        <p className="text-[13px] text-[var(--text-secondary)] leading-relaxed">请先保存草稿并结束终端任务。下载和校验完成后，Chatbase 将退出并
          {state.installed ? '自动安装更新。' : '打开安装向导。当前使用免安装版，安装后请核对数据目录。'}</p>
        <button type="button" onClick={() => run('install')}
          className="inline-flex items-center gap-2 rounded-lg bg-[var(--text-primary)] text-[var(--bg-canvas)] px-3 py-2 text-[13px] font-medium">
          <Download size={15} />下载并安装 v{state.latest}
        </button>
      </>}
      <a href={releases} target="_blank" rel="noreferrer" className="flex items-center gap-1 text-[13px] text-[var(--accent-line)]">
        查看 GitHub 发布页<ArrowUpRight size={14} />
      </a>
    </div>
    <div className="border-t border-[var(--border-subtle)] pt-5">
      <div className="flex justify-between items-center font-medium">网页桥接扩展
        <span className="text-[13px] text-[var(--text-secondary)]">{bridgeVersion === null ? '未连接' : bridgeVersion ? 'v' + bridgeVersion : '需重载'}</span>
      </div>
      <p className="text-[13px] text-[var(--text-secondary)] mt-2 leading-relaxed">
        扩展单独更新。解压发布页的 Web Bridge 压缩包，替换原扩展文件后，在浏览器扩展管理页点击「重新加载」。新增网站权限需要在浏览器中确认。
      </p>
    </div>
  </div>;
}
