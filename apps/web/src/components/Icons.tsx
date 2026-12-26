import React from 'react';
import { faOpenai } from '@fortawesome/free-brands-svg-icons';
import { siClaude, siGooglegemini } from 'simple-icons';
import { AIProviderId } from '../types/study';

export function ProviderGlyph({
  provider,
  className = 'w-3.5 h-3.5',
}: {
  provider: AIProviderId;
  className?: string;
}) {
  if (provider === 'chatgpt-web') {
    const [width, height, , , path] = faOpenai.icon;
    return (
      <svg viewBox={`0 0 ${width} ${height}`} fill="currentColor" className={className} aria-hidden="true">
        <path d={path as string} />
      </svg>
    );
  }
  if (provider === 'gemini-web' || provider === 'claude-web') {
    const icon = provider === 'gemini-web' ? siGooglegemini : siClaude;
    return (
      <svg viewBox="0 0 24 24" fill="currentColor" className={className} aria-hidden="true">
        <path d={icon.path} />
      </svg>
    );
  }
  return (
    <svg viewBox="0 0 16 16" fill="none" className={className} aria-hidden="true">
      <circle cx="6.2" cy="8" r="3.8" stroke="currentColor" strokeWidth="1.3" />
      <circle cx="9.8" cy="8" r="3.8" stroke="currentColor" strokeWidth="1.3" />
    </svg>
  );
}
