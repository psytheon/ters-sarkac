import katex from 'katex'
import 'katex/dist/katex.min.css'
export const Tex = ({ t, block }: { t: string; block?: boolean }) =>
  <span className={block ? 'eq' : undefined} dangerouslySetInnerHTML={{ __html: katex.renderToString(t, { displayMode: block, throwOnError: false }) }} />
