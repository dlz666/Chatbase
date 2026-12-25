import React from 'react';
import { AIProviderId } from '../types/study';

export function ProviderGlyph({
  provider,
  className = 'w-3.5 h-3.5',
}: {
  provider: AIProviderId;
  className?: string;
}) {
  if (provider === 'chatgpt-web') {
    return (
      <svg viewBox="0 0 16 16" fill="none" className={className}>
        <circle cx="8" cy="8" r="5.75" stroke="currentColor" strokeWidth="1.35" />
        <path
          d="M5.4 6.5L8 5l2.6 1.5v3L8 11 5.4 9.5v-3Z"
          stroke="currentColor"
          strokeWidth="1.2"
          strokeLinejoin="round"
        />
      </svg>
    );
  }
  if (provider === 'gemini-web') {
    return (
      <svg viewBox="0 0 16 16" fill="none" className={className}>
        <path
          d="M8 1.8C8.35 5.35 10.65 7.65 14.2 8 10.65 8.35 8.35 10.65 8 14.2 7.65 10.65 5.35 8.35 1.8 8 5.35 7.65 7.65 5.35 8 1.8Z"
          stroke="currentColor"
          strokeWidth="1.3"
          strokeLinejoin="round"
        />
      </svg>
    );
  }
  if (provider === 'claude-web') {
    return (
      <svg viewBox="0 0 16 16" fill="none" className={className}>
        <path
          d="M8 2.5v11M3.2 5.2l9.6 5.6M12.8 5.2l-9.6 5.6"
          stroke="currentColor"
          strokeWidth="1.35"
          strokeLinecap="round"
        />
      </svg>
    );
  }
  return (
    <svg viewBox="0 0 16 16" fill="none" className={className}>
      <circle cx="6.2" cy="8" r="3.8" stroke="currentColor" strokeWidth="1.3" />
      <circle cx="9.8" cy="8" r="3.8" stroke="currentColor" strokeWidth="1.3" />
    </svg>
  );
}
