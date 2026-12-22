import React from 'react';
import { Trophy, Medal, RefreshCw } from 'lucide-react';
import Avatar from './Avatar.jsx';

export default function Leaderboard({ entries, currentName, onRefresh, loading }) {
  const normalizedMe = String(currentName || '').trim().toLowerCase();

  return (
    <div className="w-full max-w-3xl mx-auto bg-zinc-900/80 border border-zinc-800 rounded-2xl p-4 sm:p-6 shadow-xl">
      <div className="flex items-center justify-between gap-3 mb-5">
        <div className="flex items-center gap-2.5">
          <div className="p-2 rounded-xl bg-amber-500/15 text-amber-400">
            <Trophy className="w-5 h-5" />
          </div>
          <div>
            <h2 className="text-lg sm:text-xl font-bold text-zinc-100">Global Leaderboard</h2>
            <p className="text-xs text-zinc-400">Live ELO standings across 3 min, 5 min &amp; 10 min games</p>
          </div>
        </div>
        <button
          type="button"
          onClick={onRefresh}
          disabled={loading}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-xs font-medium text-zinc-200 transition cursor-pointer disabled:opacity-50"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          Refresh
        </button>
      </div>

      {entries.length === 0 ? (
        <div className="text-center py-12 text-zinc-400 text-sm">
          No completed games yet. Create a challenge link and play the first rated match!
        </div>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-zinc-800 text-[11px] uppercase tracking-wider text-zinc-400">
                <th className="py-2.5 px-2 sm:px-3">Rank</th>
                <th className="py-2.5 px-2 sm:px-3">Player</th>
                <th className="py-2.5 px-2 sm:px-3 text-right">ELO</th>
                <th className="py-2.5 px-2 sm:px-3 text-right">W / L / D</th>
                <th className="py-2.5 px-2 sm:px-3 text-right hidden sm:table-cell">Win %</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-800/70 text-sm">
              {entries.map((entry) => {
                const isMe = entry.name.trim().toLowerCase() === normalizedMe;
                return (
                  <tr
                    key={entry.name}
                    className={`transition ${isMe ? 'bg-emerald-500/10' : 'hover:bg-zinc-800/40'}`}
                  >
                    <td className="py-3 px-2 sm:px-3 font-semibold">
                      {entry.rank <= 3 ? (
                        <span
                          className={`inline-flex items-center gap-1 ${
                            entry.rank === 1
                              ? 'text-amber-400'
                              : entry.rank === 2
                                ? 'text-zinc-300'
                                : 'text-amber-700'
                          }`}
                        >
                          <Medal className="w-4 h-4" />
                          #{entry.rank}
                        </span>
                      ) : (
                        <span className="text-zinc-400">#{entry.rank}</span>
                      )}
                    </td>
                    <td className="py-3 px-2 sm:px-3 font-medium text-zinc-100">
                      <div className="flex items-center gap-2">
                        <Avatar avatar={entry.avatar} name={entry.name} size="xs" />
                        <span className="truncate max-w-[120px] sm:max-w-none">{entry.name}</span>
                        {isMe && (
                          <span className="text-[10px] uppercase tracking-wider px-1.5 py-0.5 rounded bg-emerald-500/20 text-emerald-300">
                            You
                          </span>
                        )}
                      </div>
                    </td>
                    <td className="py-3 px-2 sm:px-3 text-right font-mono font-bold text-emerald-400">
                      {entry.elo}
                    </td>
                    <td className="py-3 px-2 sm:px-3 text-right font-mono text-xs text-zinc-300">
                      <span className="text-emerald-400">{entry.wins}</span>/
                      <span className="text-rose-400">{entry.losses}</span>/
                      <span className="text-zinc-400">{entry.draws}</span>
                    </td>
                    <td className="py-3 px-2 sm:px-3 text-right font-mono text-xs text-zinc-300 hidden sm:table-cell">
                      {entry.winRate}%
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
