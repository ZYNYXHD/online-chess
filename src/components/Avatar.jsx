import React from 'react';

export const AVATAR_PRESETS = [
  { id: 'preset:king', emoji: '♔', bg: 'from-emerald-500 to-teal-700' },
  { id: 'preset:queen', emoji: '♕', bg: 'from-amber-500 to-orange-700' },
  { id: 'preset:knight', emoji: '♘', bg: 'from-sky-500 to-indigo-700' },
  { id: 'preset:rook', emoji: '♖', bg: 'from-rose-500 to-pink-700' },
  { id: 'preset:bishop', emoji: '♗', bg: 'from-violet-500 to-purple-700' },
  { id: 'preset:pawn', emoji: '♙', bg: 'from-zinc-500 to-zinc-700' },
];

export default function Avatar({ avatar, name = 'P', size = 'md', className = '' }) {
  const sizeClasses = {
    xs: 'w-6 h-6 text-xs',
    sm: 'w-8 h-8 text-sm',
    md: 'w-10 h-10 text-base',
    lg: 'w-16 h-16 text-2xl',
  }[size] || 'w-10 h-10 text-base';

  if (avatar && avatar.startsWith('data:image/')) {
    return (
      <img
        src={avatar}
        alt={name}
        className={`${sizeClasses} rounded-full object-cover ring-1 ring-zinc-700 shrink-0 ${className}`}
      />
    );
  }

  const preset = AVATAR_PRESETS.find((p) => p.id === avatar);
  if (preset) {
    return (
      <div
        className={`${sizeClasses} rounded-full bg-gradient-to-br ${preset.bg} flex items-center justify-center text-white font-bold shadow-inner ring-1 ring-white/15 shrink-0 select-none ${className}`}
      >
        {preset.emoji}
      </div>
    );
  }

  const initial = String(name || 'P').trim().charAt(0).toUpperCase() || 'P';
  return (
    <div
      className={`${sizeClasses} rounded-full bg-gradient-to-br from-zinc-700 to-zinc-800 flex items-center justify-center text-zinc-100 font-bold ring-1 ring-zinc-600 shrink-0 select-none ${className}`}
    >
      {initial}
    </div>
  );
}
