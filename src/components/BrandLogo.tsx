import React from 'react';

export const BrandLogo: React.FC<{ size?: number }> = ({ size = 42 }) => (
  <svg
    width={size}
    height={size}
    viewBox="0 0 36 36"
    fill="none"
    xmlns="http://www.w3.org/2000/svg"
    aria-hidden="true"
    className="shrink-0"
  >
    <rect width="36" height="36" rx="8" fill="#0F5C6E" />
    <path
      d="M9 12.5C9 11.6716 9.67157 11 10.5 11H15.5C16.8807 11 18 12.1193 18 13.5V25C18 23.8954 17.1046 23 16 23H10.5C9.67157 23 9 22.3284 9 21.5V12.5Z"
      fill="#FFFFFF"
    />
    <path
      d="M27 12.5C27 11.6716 26.3284 11 25.5 11H20.5C19.1193 11 18 12.1193 18 13.5V25C18 23.8954 18.8954 23 20 23H25.5C26.3284 23 27 22.3284 27 21.5V12.5Z"
      fill="#90D0E5"
    />
    <rect
      x="16.5"
      y="7"
      width="3"
      height="3"
      rx="0.75"
      transform="rotate(45 18 8.5)"
      fill="#FC8D67"
    />
  </svg>
);

export const LivingBackground: React.FC<{ variant?: 'login' | 'platform' }> = ({
  variant = 'login',
}) => (
  <div aria-hidden="true" className="pointer-events-none absolute inset-0 overflow-hidden">
    <div className="animate-float-slow absolute -top-32 -right-24 w-[520px] h-[520px] rounded-full bg-info-container/70 opacity-60" />
    <div className="animate-float-slow-reverse absolute -bottom-40 -left-24 w-[560px] h-[560px] rounded-full bg-light-secondary-container/45 opacity-55" />
    <div
      className={`absolute ${
        variant === 'login' ? 'top-1/2 w-[720px] h-[720px]' : 'top-1/3 w-[760px] h-[760px]'
      } left-1/2 -translate-x-1/2 -translate-y-1/2 rounded-full border border-light-outline-variant/30`}
    />
    <div
      className={`absolute ${
        variant === 'login' ? 'top-1/2 w-[980px] h-[980px]' : 'top-1/3 w-[1040px] h-[1040px]'
      } left-1/2 -translate-x-1/2 -translate-y-1/2 rounded-full border border-light-outline-variant/20`}
    />
  </div>
);
