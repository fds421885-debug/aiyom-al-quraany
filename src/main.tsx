import { createRoot } from 'react-dom/client';
import App from './App.tsx';
import './index.css';

const origConsoleError = console.error.bind(console);
console.error = (...args: unknown[]) => {
  const joined = args.map((a) => String(a ?? '')).join(' ');
  const lower = joined.toLowerCase();
  if (
    joined.includes('QuotaExceededError') ||
    joined.includes('OVER_QUERY_LIMIT') ||
    lower.includes('quota exceeded') ||
    lower.includes('free quota')
  ) {
    window.dispatchEvent(
      new CustomEvent('platform-quota-exceeded', {
        detail: { reason: 'console_quota', message: joined },
      })
    );
  }
  origConsoleError(...args);
};

createRoot(document.getElementById('root')!).render(<App />);
