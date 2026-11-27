import { useState } from 'react';
import { Mic, Plus, Trash2 } from 'lucide-react';
import {
  SPEAKER_GRADIENTS,
  deriveSpeakerInitials,
} from '../data/eventContent';
import { Speaker } from '../types/event';

interface CmsSpeakerEditorProps {
  speakers: Speaker[];
  onChange: (speakers: Speaker[]) => void;
}

export default function CmsSpeakerEditor({
  speakers,
  onChange,
}: CmsSpeakerEditorProps) {
  const [name, setName] = useState('');
  const [role, setRole] = useState('');
  const [topic, setTopic] = useState('');
  const [gradientIdx, setGradientIdx] = useState(0);

  const handleAddSpeaker = () => {
    const cleanName = name.trim();
    if (!cleanName) return;

    const newSpeaker: Speaker = {
      id: `spk-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`,
      name: cleanName.slice(0, 120),
      initials: deriveSpeakerInitials(cleanName),
      role: role.trim().slice(0, 160) || 'Guest Speaker',
      topic: topic.trim().slice(0, 160) || 'Keynote Session',
      avatarGradient: SPEAKER_GRADIENTS[gradientIdx % SPEAKER_GRADIENTS.length],
    };

    onChange([...speakers, newSpeaker]);
    setName('');
    setRole('');
    setTopic('');
    setGradientIdx((prev) => (prev + 1) % SPEAKER_GRADIENTS.length);
  };

  const handleUpdateSpeakerField = (
    id: string,
    field: 'name' | 'role' | 'topic',
    value: string
  ) => {
    onChange(
      speakers.map((spk) => {
        if (spk.id !== id) return spk;
        const updated = { ...spk, [field]: value };
        if (field === 'name') {
          updated.initials = deriveSpeakerInitials(value);
        }
        return updated;
      })
    );
  };

  const handleRemoveSpeaker = (id: string) => {
    onChange(speakers.filter((spk) => spk.id !== id));
  };

  return (
    <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-4 space-y-4">
      <div className="flex items-center justify-between">
        <div>
          <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
            <Mic className="w-4 h-4 text-indigo-600" aria-hidden="true" />
            <span>Event Speakers ({speakers.length})</span>
          </h3>
          <p className="text-xs text-slate-500 mt-0.5">
            Speakers added here appear exclusively for this event on the public registration page.
          </p>
        </div>
      </div>

      {speakers.length > 0 && (
        <div className="space-y-2.5">
          {speakers.map((spk) => (
            <div
              key={spk.id}
              className="bg-white rounded-lg border border-slate-200 p-3 flex flex-col sm:flex-row sm:items-center gap-3"
            >
              <div
                className={`w-10 h-10 rounded-full bg-gradient-to-br ${spk.avatarGradient} flex items-center justify-center text-white font-bold text-xs shrink-0`}
                aria-hidden="true"
              >
                {spk.initials}
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 flex-1">
                <input
                  type="text"
                  value={spk.name}
                  onChange={(e) =>
                    handleUpdateSpeakerField(spk.id, 'name', e.target.value)
                  }
                  placeholder="Speaker Name"
                  aria-label="Speaker Name"
                  className="rounded-md border border-slate-300 px-2.5 py-1.5 text-xs font-semibold text-slate-900"
                />
                <input
                  type="text"
                  value={spk.role}
                  onChange={(e) =>
                    handleUpdateSpeakerField(spk.id, 'role', e.target.value)
                  }
                  placeholder="Role / Organization"
                  aria-label="Speaker Role"
                  className="rounded-md border border-slate-300 px-2.5 py-1.5 text-xs text-slate-700"
                />
                <input
                  type="text"
                  value={spk.topic}
                  onChange={(e) =>
                    handleUpdateSpeakerField(spk.id, 'topic', e.target.value)
                  }
                  placeholder="Session Topic"
                  aria-label="Speaker Topic"
                  className="rounded-md border border-slate-300 px-2.5 py-1.5 text-xs text-indigo-700"
                />
              </div>
              <button
                type="button"
                onClick={() => handleRemoveSpeaker(spk.id)}
                aria-label={`Remove speaker ${spk.name}`}
                className="inline-flex items-center justify-center gap-1 px-2.5 py-1.5 rounded-md border border-red-200 text-red-600 hover:bg-red-50 text-xs font-semibold cursor-pointer shrink-0"
              >
                <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Remove</span>
              </button>
            </div>
          ))}
        </div>
      )}

      <div className="bg-white rounded-lg border border-dashed border-slate-300 p-3 space-y-3">
        <p className="text-xs font-semibold text-slate-700">Add a Speaker</p>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
          <input
            type="text"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Speaker full name"
            className="rounded-lg border border-slate-300 px-3 py-2 text-xs"
          />
          <input
            type="text"
            value={role}
            onChange={(e) => setRole(e.target.value)}
            placeholder="Title & Organization"
            className="rounded-lg border border-slate-300 px-3 py-2 text-xs"
          />
          <input
            type="text"
            value={topic}
            onChange={(e) => setTopic(e.target.value)}
            placeholder="Talk / Workshop Topic"
            className="rounded-lg border border-slate-300 px-3 py-2 text-xs"
          />
        </div>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <span className="text-[11px] font-medium text-slate-500">Badge color:</span>
            {SPEAKER_GRADIENTS.map((grad, idx) => (
              <button
                key={grad}
                type="button"
                onClick={() => setGradientIdx(idx)}
                aria-label={`Select speaker avatar color ${idx + 1}`}
                className={`w-5 h-5 rounded-full bg-gradient-to-br ${grad} cursor-pointer ${
                  gradientIdx === idx ? 'ring-2 ring-offset-1 ring-indigo-600' : 'opacity-70'
                }`}
              />
            ))}
          </div>
          <button
            type="button"
            onClick={handleAddSpeaker}
            disabled={!name.trim() || speakers.length >= 20}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-indigo-50 hover:bg-indigo-100 text-indigo-700 text-xs font-semibold cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
          >
            <Plus className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Add Speaker</span>
          </button>
        </div>
      </div>
    </div>
  );
}
