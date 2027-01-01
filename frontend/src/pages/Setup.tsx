import { ReactNode } from 'react';
import guide from '../../../server/README.md?raw';
import { Card, Page } from '../components/ui';

const REPO = 'https://github.com/tandonayaan-glitch/3D-printing-Service/blob/claude/vibrant-wozniak-ln6gwo/';

/** Bold, inline code and links: all the guide uses inside a line. */
function inline(text: string): ReactNode[] {
  return text.split(/(\*\*[^*]+\*\*|`[^`]+`|\[[^\]]+\]\([^)]+\))/).map((part, i) => {
    if (part.startsWith('**')) return <b key={i}>{part.slice(2, -2)}</b>;
    if (part.startsWith('`')) return <code key={i} className="rounded bg-panel-2 px-1 py-0.5 font-mono text-[0.92em] break-all">{part.slice(1, -1)}</code>;
    const link = /^\[([^\]]+)\]\(([^)]+)\)$/.exec(part);
    if (link) return <a key={i} className="text-accent underline" href={new URL(link[2], `${REPO}server/`).href} target="_blank" rel="noreferrer">{link[1]}</a>;
    return part;
  });
}

/** server/README.md drawn as a page, so there is one copy of the instructions. */
function blocks(source: string): ReactNode[] {
  const lines = source.replace(/\r/g, '').split('\n');
  const out: ReactNode[] = [];
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (!line.trim() || line.startsWith('# ')) continue;
    if (line.startsWith('```')) {
      const code: string[] = [];
      while (++i < lines.length && !lines[i].startsWith('```')) code.push(lines[i]);
      out.push(<pre key={i} className="overflow-x-auto rounded-xl bg-panel-2 p-3 font-mono text-xs"><code>{code.join('\n')}</code></pre>);
    } else if (line.startsWith('## ')) {
      out.push(<h2 key={i} className="border-t border-line pt-4 text-lg font-semibold">{line.slice(3)}</h2>);
    } else if (line.startsWith('### ')) {
      out.push(<h3 key={i} className="pt-2 text-[15px] font-semibold">{line.slice(4)}</h3>);
    } else {
      const item = /^(- |\d+\. )/;
      const first = item.exec(line);
      // A paragraph or list item runs on until a blank line or the next block.
      const take = () => {
        let text = lines[i].replace(item, '').trim();
        while (i + 1 < lines.length && lines[i + 1].trim() && !/^(#|```)/.test(lines[i + 1]) && !item.test(lines[i + 1].trim())) text += ` ${lines[++i].trim()}`;
        return text;
      };
      if (!first) { out.push(<p key={i}>{inline(take())}</p>); continue; }
      const rows: ReactNode[] = [<li key={i}>{inline(take())}</li>];
      while (i + 1 < lines.length && item.test(lines[i + 1])) { i++; rows.push(<li key={i}>{inline(take())}</li>); }
      const List = first[1] === '- ' ? 'ul' : 'ol';
      out.push(<List key={`l${i}`} start={List === 'ol' ? parseInt(first[1], 10) : undefined} className={`space-y-1.5 pl-5 ${List === 'ul' ? 'list-disc' : 'list-decimal'}`}>{rows}</List>);
    }
  }
  return out;
}

export default function Setup() {
  return (
    <Page title="Setup guide" description="Run A1 Studio on a Raspberry Pi or Android phone so the queue keeps going without your computer.">
      <Card className="max-w-3xl"><div className="space-y-3 text-[13px] leading-6">{blocks(guide)}</div></Card>
    </Page>
  );
}
