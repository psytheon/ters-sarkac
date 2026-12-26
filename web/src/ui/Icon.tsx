const P = {
  play: <path d="M7 4.8v14.4L19 12z" fill="currentColor" stroke="none" />,
  pause: <path d="M8 5v14M16 5v14" strokeWidth={3} />,
  restart: <path d="M4 12a8 8 0 1 0 2.6-5.9M4 4v4.5h4.5" />,
  left: <path d="M19 12H5m6-6-6 6 6 6" />, right: <path d="M5 12h14m-6-6 6 6-6 6" />,
  settings: <path d="M4 7h9m5 0h2M4 17h2m5 0h9M15.5 4.5v5M8.5 14.5v5" />,
  chart: <path d="M3 13c2.5 0 2.5-8 5-8s3 14 6 14 2.5-7 7-7" />,
  close: <path d="m6 6 12 12M18 6 6 18" />, up: <path d="m6 15 6-6 6 6" />,
  download: <path d="M12 4v11m-5-4 5 5 5-5M5 20h14" />,
}
export type IconName = keyof typeof P
export const Icon = ({ n }: { n: IconName }) => <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{P[n]}</svg>
