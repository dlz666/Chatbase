import { memo } from 'react';
import { snapshotImage } from '../../../../shared/snapshot';

// Leave ordinary prompts literal. Only display self-contained images on their own line.
export const QuestionContent = memo(function QuestionContent({ text }: { text: string }) {
  if (!text.includes('](data:image/')) return text;
  return text.split('\n').map((line, index) => {
    const split = line.indexOf('](');
    const src = line.startsWith('![') && split > 1 && line.endsWith(')') ? line.slice(split + 2, -1) : '';
    if (!snapshotImage.test(src)) return line && <div key={index}>{line}</div>;
    return <img key={index} src={src} alt={line.slice(2, split) || '提问图片'}
      className="my-1 max-w-full rounded-xl object-contain" loading="lazy" />;
  });
});
