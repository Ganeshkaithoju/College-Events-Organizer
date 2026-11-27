import { ArrowRight, Calendar, Clock, MapPin, Mic, Users } from 'lucide-react';
import {
  formatEventDateRange,
  formatShortEventDate,
  getDaysUntilCloseLabel,
  sortActiveEventsBySoonestExpiry,
} from '../data/eventContent';
import { EventRecord } from '../types/event';

interface AvailableEventsSectionProps {
  events: EventRecord[];
  selectedEventId?: string | null;
  onRegisterEvent: (event: EventRecord) => void;
}

export default function AvailableEventsSection({
  events,
  selectedEventId,
  onRegisterEvent,
}: AvailableEventsSectionProps) {
  const activeEvents = sortActiveEventsBySoonestExpiry(events);

  return (
    <section className="max-w-5xl mx-auto px-4 sm:px-6 pt-14 pb-4">
      <div className="text-center max-w-2xl mx-auto mb-8">
        <h2 className="text-2xl sm:text-3xl font-bold text-slate-900 tracking-tight">
          Available Events Open for Registration
        </h2>
        <p className="mt-2 text-slate-600 text-base">
          Choose an event below and click Register Now to pre-select it and view its speakers.
        </p>
      </div>

      {activeEvents.length === 0 ? (
        <div className="bg-white rounded-xl p-8 card-shadow border border-slate-100 text-center">
          <p className="text-base font-semibold text-slate-800">
            No upcoming events are currently open for registration.
          </p>
          <p className="mt-1 text-sm text-slate-500">
            New campus events added through Organizer CMS will appear here automatically.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          {activeEvents.map((evt, index) => {
            const seatsRemaining = Math.max(0, evt.maxAttendees - evt.registeredCount);
            const isSelected = selectedEventId === evt.id;
            const isClosingSoonest = index === 0;
            const closeLabel = getDaysUntilCloseLabel(evt);
            const speakerCount = evt.speakers?.length || 0;

            return (
              <article
                key={evt.id}
                className={`bg-white rounded-xl p-6 card-shadow border transition-colors flex flex-col justify-between gap-5 ${
                  isSelected
                    ? 'border-indigo-500 ring-2 ring-indigo-600/15'
                    : 'border-slate-100'
                }`}
              >
                <div>
                  <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
                    <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-amber-700 bg-amber-50 border border-amber-200 px-2.5 py-1 rounded-md">
                      <Clock className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                      <span>
                        Reg closes {formatShortEventDate(evt.regCloseDate)} ({closeLabel})
                      </span>
                    </span>
                    {isClosingSoonest && activeEvents.length > 1 && (
                      <span className="text-[11px] font-bold uppercase tracking-wider text-indigo-700 bg-indigo-50 px-2.5 py-1 rounded-md">
                        Closing Soonest
                      </span>
                    )}
                  </div>

                  <h3 className="text-lg font-bold text-slate-900 leading-snug">
                    {evt.name}
                  </h3>
                  {evt.tagline && (
                    <p className="text-xs font-medium text-slate-500 mt-1">{evt.tagline}</p>
                  )}

                  <div className="mt-3 space-y-1.5 text-sm text-slate-600">
                    <p className="flex items-center gap-2">
                      <Calendar className="w-4 h-4 text-indigo-600 shrink-0" aria-hidden="true" />
                      <span>{formatEventDateRange(evt.startDate, evt.endDate)}</span>
                    </p>
                    <p className="flex items-center gap-2 text-xs text-slate-600">
                      <MapPin className="w-4 h-4 text-sky-500 shrink-0" aria-hidden="true" />
                      <span>{evt.venue || 'Main Auditorium, Block A'}</span>
                    </p>
                    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-500 tabular-nums pt-0.5">
                      <span className="inline-flex items-center gap-1.5">
                        <Users className="w-3.5 h-3.5 text-slate-400 shrink-0" aria-hidden="true" />
                        <span>
                          {seatsRemaining} of {evt.maxAttendees} seats left
                        </span>
                      </span>
                      <span className="inline-flex items-center gap-1.5">
                        <Mic className="w-3.5 h-3.5 text-indigo-500 shrink-0" aria-hidden="true" />
                        <span>
                          {speakerCount} Speaker{speakerCount === 1 ? '' : 's'}
                        </span>
                      </span>
                    </div>
                  </div>
                </div>

                <div className="pt-3 border-t border-slate-100 flex items-center justify-between gap-3">
                  <span className="text-xs font-medium text-slate-500">
                    {isSelected ? 'Selected in form below' : 'Instant email confirmation'}
                  </span>
                  <button
                    type="button"
                    onClick={() => onRegisterEvent(evt)}
                    aria-label={`Register Now for ${evt.name}`}
                    className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-semibold shadow-xs transition-colors cursor-pointer shrink-0"
                  >
                    <span>Register Now</span>
                    <ArrowRight className="w-4 h-4" aria-hidden="true" />
                  </button>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </section>
  );
}
