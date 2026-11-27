import { Clock, MapPin, User } from 'lucide-react';
import { SCHEDULE_DAYS, SPEAKERS } from '../data/eventContent';

export default function SpeakersAndSchedule() {
  return (
    <>
      {/* 9. Speaker section: 4 speaker cards in a 2x2 grid */}
      <section className="max-w-5xl mx-auto px-4 sm:px-6 pt-16 pb-8">
        <div className="text-center max-w-2xl mx-auto mb-10">
          <h2 className="text-2xl sm:text-3xl font-bold text-slate-900 tracking-tight">
            Featured Keynote Speakers
          </h2>
          <p className="mt-2 text-slate-600 text-base">
            Learn directly from AI lab directors, robotics architects, cloud founders, and security researchers.
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          {SPEAKERS.map((speaker) => (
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
                <span className="inline-block mt-3 px-3 py-1 rounded-md bg-indigo-50 text-indigo-700 text-xs font-semibold">
                  {speaker.topic}
                </span>
              </div>
            </article>
          ))}
        </div>
      </section>

      {/* 10. Schedule section: vertical timeline, 3 days x 3 sessions each */}
      <section className="max-w-5xl mx-auto px-4 sm:px-6 pt-12 pb-8">
        <div className="text-center max-w-2xl mx-auto mb-10">
          <h2 className="text-2xl sm:text-3xl font-bold text-slate-900 tracking-tight">
            3-Day Summit Schedule
          </h2>
          <p className="mt-2 text-slate-600 text-base">
            Nine curated sessions spanning foundation AI, autonomous robotics, cloud security, and startup demos.
          </p>
        </div>

        <div className="space-y-8">
          {SCHEDULE_DAYS.map((day) => (
            <div
              key={day.dayLabel}
              className="bg-white rounded-xl p-6 sm:p-8 card-shadow border border-slate-100"
            >
              <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 pb-5 border-b border-slate-200">
                <div>
                  <span className="text-xs font-bold uppercase tracking-wider text-indigo-600">
                    {day.dayLabel} · {day.dateLabel}
                  </span>
                  <h3 className="text-xl font-bold text-slate-900 mt-1">{day.theme}</h3>
                </div>
              </div>

              <ol className="mt-6 relative border-l-2 border-indigo-100 ml-2 sm:ml-3 space-y-6">
                {day.sessions.map((session) => (
                  <li key={session.title} className="pl-6 sm:pl-8 relative">
                    <span
                      className="absolute -left-[9px] top-1.5 w-4 h-4 rounded-full bg-indigo-600 ring-4 ring-indigo-50"
                      aria-hidden="true"
                    />
                    <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-2">
                      <div>
                        <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-sky-600 tabular-nums">
                          <Clock className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                          <span>{session.time}</span>
                        </div>
                        <h4 className="text-base font-bold text-slate-900 mt-1">
                          {session.title}
                        </h4>
                        <div className="mt-1.5 flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-slate-600">
                          <span className="inline-flex items-center gap-1.5">
                            <User className="w-3.5 h-3.5 text-slate-400 shrink-0" aria-hidden="true" />
                            <span>{session.speaker}</span>
                          </span>
                          <span className="inline-flex items-center gap-1.5 text-slate-500">
                            <MapPin className="w-3.5 h-3.5 text-slate-400 shrink-0" aria-hidden="true" />
                            <span>{session.room}</span>
                          </span>
                        </div>
                      </div>
                    </div>
                  </li>
                ))}
              </ol>
            </div>
          ))}
        </div>
      </section>
    </>
  );
}
