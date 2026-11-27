import { Mic } from 'lucide-react';
import { EventRecord } from '../types/event';

interface SpeakersAndScheduleProps {
  activeEvent?: EventRecord | null;
}

export default function SpeakersAndSchedule({
  activeEvent,
}: SpeakersAndScheduleProps) {
  const speakers = activeEvent?.speakers ?? [];

  return (
    <section className="max-w-5xl mx-auto px-4 sm:px-6 pt-16 pb-8">
      <div className="text-center max-w-2xl mx-auto mb-10">
        <h2 className="text-2xl sm:text-3xl font-bold text-slate-900 tracking-tight">
          Featured Keynote Speakers
        </h2>
        <p className="mt-2 text-slate-600 text-base">
          {activeEvent
            ? `Keynote lineup for ${activeEvent.name}. Select any available event above to view its speakers.`
            : 'Learn directly from AI lab directors, robotics architects, cloud founders, and security researchers.'}
        </p>
      </div>

      {speakers.length === 0 ? (
        <div className="bg-white rounded-xl p-8 card-shadow border border-slate-100 text-center">
          <div className="w-11 h-11 rounded-full bg-indigo-50 text-indigo-600 flex items-center justify-center mx-auto mb-3">
            <Mic className="w-5 h-5" aria-hidden="true" />
          </div>
          <p className="text-sm font-semibold text-slate-800">
            {activeEvent
              ? `Speaker lineup for ${activeEvent.name} will be announced shortly.`
              : 'No keynote speakers scheduled yet.'}
          </p>
          <p className="mt-1 text-xs text-slate-500">
            Organizers can add or update speakers per event inside Organizer CMS.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          {speakers.map((speaker) => (
            <article
              key={speaker.id}
              className="bg-white rounded-xl p-6 card-shadow border border-slate-100 flex items-start gap-4"
            >
              <div
                className={`w-14 h-14 rounded-full bg-gradient-to-br ${speaker.avatarGradient} flex items-center justify-center text-white font-bold text-lg shrink-0 shadow-sm`}
                aria-hidden="true"
              >
                {speaker.initials}
              </div>
              <div className="min-w-0">
                <h3 className="text-lg font-bold text-slate-900">{speaker.name}</h3>
                <p className="text-sm text-slate-500 mt-0.5 leading-snug">{speaker.role}</p>
                {speaker.topic && (
                  <span className="inline-block mt-3 px-3 py-1 rounded-md bg-indigo-50 text-indigo-700 text-xs font-semibold">
                    {speaker.topic}
                  </span>
                )}
              </div>
            </article>
          ))}
        </div>
      )}
    </section>
  );
}
