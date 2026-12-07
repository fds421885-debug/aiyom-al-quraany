import { createRoot } from 'react-dom/client';
import App from './App.tsx';
import './index.css';

declare global {
  interface Window {
    gm_authFailure?: () => void;
  }
}

window.gm_authFailure = () => {
  window.dispatchEvent(
    new CustomEvent('gmp-quota-exceeded', {
      detail: { reason: 'auth_failure', message: 'تعذر التحقق من مفتاح خرائط Google أو تم استنفاد الحصة.' },
    })
  );
};

const origConsoleError = console.error.bind(console);
console.error = (...args: unknown[]) => {
  const joined = args.map((a) => String(a ?? '')).join(' ');
  if (
    joined.includes('OverQuotaMapError') ||
    joined.includes('QuotaExceededError') ||
    joined.includes('REQUEST_DENIED') ||
    joined.includes('OVER_QUERY_LIMIT')
  ) {
    window.dispatchEvent(
      new CustomEvent('gmp-quota-exceeded', {
        detail: { reason: 'console_quota', message: joined },
      })
    );
  }
  origConsoleError(...args);
};

createRoot(document.getElementById('root')!).render(<App />);
