import React from 'react';
import { Flame, Shuffle, X, ArrowRight } from 'lucide-react';
import { MOVEMENT_ICONS, MOVEMENT_LABELS, PIECE_TYPES } from '../../shared/meteorChaosEngine.js';
import ChessPiece from './ChessPiece.jsx';

export default function MeteorChaosModal({ movementMap, isInitialReveal = false, onClose }) {
  if (!movementMap) return null;

  return (
    <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-xs flex items-center justify-center p-4 animate-fade-slide">
      <div className="w-full max-w-md bg-zinc-900 border border-orange-500/40 rounded-2xl p-5 shadow-2xl animate-pop-in space-y-4">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <span className="p-2 rounded-xl bg-orange-500/15 text-orange-400">
              <Flame className="w-5 h-5" />
            </span>
            <div>
              <h2 className="text-base sm:text-lg font-bold text-zinc-100">
                {isInitialReveal ? 'Meteor Chaos Rules Rolled!' : 'Randomized Movements'}
              </h2>
              <p className="text-[11px] text-zinc-400">
                Both White &amp; Black share these movement rules for this match.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-zinc-400 hover:text-zinc-200 hover:bg-zinc-800 cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="grid grid-cols-2 gap-2">
          {PIECE_TYPES.map((orig) => {
            const mapped = movementMap[orig] || orig;
            return (
              <div
                key={orig}
                className="flex items-center justify-between gap-2 p-2.5 rounded-xl bg-zinc-950/80 border border-zinc-800"
              >
                <div className="flex items-center gap-2">
                  <div className="w-7 h-7">
                    <ChessPiece type={orig} color="w" />
                  </div>
                  <span className="text-xs font-semibold text-zinc-200">
                    {MOVEMENT_LABELS[orig]}
                  </span>
                </div>
                <ArrowRight className="w-3.5 h-3.5 text-zinc-500 shrink-0" />
                <div className="flex items-center gap-1 px-2 py-1 rounded-lg bg-orange-500/15 border border-orange-500/30 text-orange-300 text-xs font-bold">
                  <span>{MOVEMENT_ICONS[mapped]}</span>
                  <span>{MOVEMENT_LABELS[mapped]}</span>
                </div>
              </div>
            );
          })}
        </div>

        <div className="text-[11px] text-zinc-400 bg-zinc-950/70 border border-zinc-800/80 rounded-xl p-3 space-y-1">
          <div className="flex items-center gap-1.5 font-semibold text-orange-300">
            <Shuffle className="w-3.5 h-3.5" />
            Meteor Strike Rules
          </div>
          <p>• A meteor warns every 5 turns and strikes after 2 moves.</p>
          <p>• Any non-king piece on the target square is destroyed; Kings always survive.</p>
        </div>

        <button
          type="button"
          onClick={onClose}
          className="w-full py-2.5 rounded-xl bg-orange-600 hover:bg-orange-500 text-white font-semibold text-sm transition cursor-pointer"
        >
          {isInitialReveal ? 'Start Match' : 'Close'}
        </button>
      </div>
    </div>
  );
}
