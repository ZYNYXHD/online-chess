import React, { useEffect, useState } from 'react';
import { X, UserPlus, Swords, Trash2, Users } from 'lucide-react';
import Avatar from './Avatar.jsx';

export default function FriendsModal({
  friends,
  onAddFriend,
  onRemoveFriend,
  onChallengeFriend,
  onClose,
}) {
  const [inputName, setInputName] = useState('');
  const [summaries, setSummaries] = useState({});

  useEffect(() => {
    if (friends.length === 0) return;
    fetch('/api/friends/summary', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ names: friends.map((f) => f.name) }),
    })
      .then((r) => r.json())
      .then((d) => {
        if (Array.isArray(d.friends)) {
          const map = {};
          for (const item of d.friends) {
            map[item.name.toLowerCase()] = item;
          }
          setSummaries(map);
        }
      })
      .catch(() => {});
  }, [friends]);

  function handleAdd(e) {
    e.preventDefault();
    const trimmed = inputName.trim();
    if (!trimmed) return;
    onAddFriend({ name: trimmed.slice(0, 24), avatar: null });
    setInputName('');
  }

  return (
    <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-xs flex items-center justify-center p-4">
      <div className="w-full max-w-md bg-zinc-900 border border-zinc-800 rounded-2xl p-5 shadow-2xl animate-pop-in">
        <div className="flex items-center justify-between mb-4">
          <div className="flex items-center gap-2">
            <Users className="w-5 h-5 text-emerald-400" />
            <h2 className="text-lg font-bold text-zinc-100">Friends</h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-zinc-400 hover:text-zinc-200 hover:bg-zinc-800 cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Add friend form */}
        <form onSubmit={handleAdd} className="flex gap-2 mb-4">
          <input
            type="text"
            value={inputName}
            onChange={(e) => setInputName(e.target.value)}
            placeholder="Enter friend's player name..."
            className="flex-1 px-3 py-2 rounded-xl bg-zinc-950 border border-zinc-800 focus:border-emerald-500 focus:outline-none text-sm text-zinc-100"
          />
          <button
            type="submit"
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-xs font-semibold text-white cursor-pointer"
          >
            <UserPlus className="w-4 h-4" />
            Add
          </button>
        </form>

        {/* Friends list */}
        <div className="max-h-72 overflow-y-auto thin-scroll space-y-2">
          {friends.length === 0 ? (
            <div className="text-center py-8 text-xs text-zinc-500">
              No friends added yet. Add a player by name above or click &ldquo;+ Add Friend&rdquo; during a match!
            </div>
          ) : (
            friends.map((f) => {
              const info = summaries[f.name.toLowerCase()];
              const elo = info?.elo ?? 1200;
              const avatar = info?.avatar || f.avatar;
              return (
                <div
                  key={f.name}
                  className="flex items-center justify-between gap-2 p-2.5 rounded-xl bg-zinc-950/70 border border-zinc-800/80"
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <Avatar avatar={avatar} name={f.name} size="sm" />
                    <div className="min-w-0">
                      <div className="text-sm font-semibold text-zinc-100 truncate">{f.name}</div>
                      <div className="text-[11px] font-mono text-zinc-400">
                        ELO {elo}
                        {info ? ` • ${info.wins}W/${info.losses}L` : ''}
                      </div>
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => {
                        onChallengeFriend(f);
                        onClose();
                      }}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-emerald-600/20 hover:bg-emerald-600/30 text-emerald-300 text-xs font-medium cursor-pointer"
                      title="Create challenge link"
                    >
                      <Swords className="w-3.5 h-3.5" />
                      Play
                    </button>
                    <button
                      type="button"
                      onClick={() => onRemoveFriend(f.name)}
                      className="p-1.5 rounded-lg text-zinc-500 hover:text-rose-400 hover:bg-zinc-800 cursor-pointer"
                      title="Remove friend"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
}
