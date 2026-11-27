import { useEffect, useState } from 'react';
import { Calendar, MapPin, Mic, SlidersHorizontal, Ticket, Users } from 'lucide-react';
import {
  formatEventDateRange,
  formatShortEventDate,
  selectActiveHeroEvent,
} from '../data/eventContent';
import { EventRecord } from '../types/event';

interface HeroSectionProps {
  events: EventRecord[];
  onOpenCms: () => void;
  onRegisterEvent: (event: EventRecord) => void;
}

interface CountdownState {
  days: number;
  hours: number;
  minutes: number;
  seconds: number;
}

function calculateCountdown(targetIso: string): CountdownState {
  const targetMs = new Date(targetIso).getTime();
  const diff = Number.isFinite(targetMs) ? Math.max(0, targetMs - Date.now()) : 0;
  return {
    days: Math.floor(diff / (1000 * 60 * 60 * 24)),
    hours: Math.floor((diff / (1000 * 60 * 60)) % 24),
    minutes: Math.floor((diff / (1000 * 60)) % 60),
    seconds: Math.floor((diff / 1000) % 60),
  };
}

function padTwo(value: number): string {
  return String(value).padStart(2, '0');
}

export default function HeroSection({
  events,
  onOpenCms,
  onRegisterEvent,
}: HeroSectionProps) {
  const activeEvent = selectActiveHeroEvent(events);

  const eventTitle = activeEvent
    ? activeEvent.name
    : 'No Active Events Currently Open';
  const eventTagline = activeEvent?.tagline || 'Innovate · Connect · Inspire';
  const eventVenue = activeEvent?.venue || 'Main Auditorium, Block A';
  const eventDateLabel = activeEvent
    ? formatEventDateRange(activeEvent.startDate, activeEvent.endDate)
    : 'Check back for upcoming dates';
  const countdownTargetDate = activeEvent
    ? activeEvent.regCloseDate || activeEvent.endDate || activeEvent.startDate
    : '';
  const countdownTargetIso = countdownTargetDate
    ? `${countdownTargetDate}T23:59:59`
    : '';
  const countdownHeading = activeEvent
    ? `Registration Closes ${formatShortEventDate(countdownTargetDate)}`
    : 'Registrations Closed · No Active Upcoming Event';

  const [countdown, setCountdown] = useState<CountdownState>(() =>
    activeEvent && countdownTargetIso
      ? calculateCountdown(countdownTargetIso)
      : { days: 0, hours: 0, minutes: 0, seconds: 0 }
  );

  useEffect(() => {
    if (!activeEvent || !countdownTargetIso) {
      setCountdown({ days: 0, hours: 0, minutes: 0, seconds: 0 });
      return;
    }

    setCountdown(calculateCountdown(countdownTargetIso));
    const intervalId = window.setInterval(() => {
      setCountdown(calculateCountdown(countdownTargetIso));
    }, 1000);

    return () => {
      window.clearInterval(intervalId);
    };
  }, [activeEvent, countdownTargetIso]);

  const countdownUnits = [
    { label: 'Days', value: countdown.days },
    { label: 'Hours', value: countdown.hours },
    { label: 'Minutes', value: countdown.minutes },
    { label: 'Seconds', value: countdown.seconds },
  ];

  const expectedCapacity = activeEvent?.maxAttendees || 300;
  const speakerCount = activeEvent?.speakers?.length || 0;

  const highlights = [
    {
      title: `${expectedCapacity}+ Attendees Expected`,
      description: 'Engineers, student builders, and researchers across 40+ colleges.',
      Icon: Users,
    },
    {
      title:
        speakerCount > 0
          ? `${speakerCount} Keynote Speaker${speakerCount === 1 ? '' : 's'}`
          : 'Curated Keynote Sessions',
      description: 'Industry CTOs, AI lab directors, and robotics architects.',
      Icon: Mic,
    },
    {
      title: 'Free Entry for Students',
      description: 'Full access to keynotes, workshops, expo booths, and hackathons.',
      Icon: Ticket,
    },
  ];

  return (
    <>
      <section className="relative w-full bg-gradient-to-br from-indigo-600 to-sky-500 text-white">
        <button
          type="button"
          onClick={onOpenCms}
          aria-label="Open EventCMS Organizer Portal"
          className="absolute top-4 right-4 sm:top-6 sm:right-6 inline-flex items-center gap-2 px-3.5 py-2 rounded-lg bg-white/15 hover:bg-white/25 text-white text-xs font-semibold backdrop-blur-sm border border-white/25 transition-colors cursor-pointer whitespace-nowrap"
        >
          <SlidersHorizontal className="w-3.5 h-3.5" aria-hidden="true" />
          <span>Organizer CMS</span>
        </button>

        <div className="max-w-4xl mx-auto px-4 sm:px-6 pt-16 pb-20 sm:pt-20 sm:pb-24 text-center">
          <div className="flex justify-center mb-5">
            <svg
              className="w-12 h-12 text-white"
              viewBox="0 0 48 48"
              fill="none"
              xmlns="http://www.w3.org/2000/svg"
              role="img"
              aria-label="College Crest Shield Logo"
            >
              <path
                d="M24 4L8 10.5V22.5C8 33.1 14.8 42.3 24 45C33.2 42.3 40 33.1 40 22.5V10.5L24 4Z"
                stroke="currentColor"
                strokeWidth="3"
                strokeLinejoin="round"
                fill="rgba(255,255,255,0.14)"
              />
              <path
                d="M24 14V34M16 20H32M18 28H30"
                stroke="currentColor"
                strokeWidth="2.5"
                strokeLinecap="round"
              />
            </svg>
          </div>

          <h1 className="text-3xl sm:text-5xl font-extrabold tracking-tight leading-tight text-balance">
            {eventTitle}
          </h1>

          <p className="mt-3 text-lg sm:text-xl font-medium text-sky-100">
            {eventTagline}
          </p>

          <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
            <span className="inline-flex items-center gap-2 bg-white text-indigo-700 px-4 py-1.5 rounded-full text-sm font-semibold shadow-sm">
              <Calendar className="w-4 h-4 text-indigo-600 shrink-0" aria-hidden="true" />
              <span>{eventDateLabel}</span>
            </span>
            <span className="inline-flex items-center gap-2 bg-white text-indigo-700 px-4 py-1.5 rounded-full text-sm font-semibold shadow-sm">
              <MapPin className="w-4 h-4 text-sky-500 shrink-0" aria-hidden="true" />
              <span>{eventVenue}</span>
            </span>
          </div>

          <div className="mt-8">
            <p className="text-xs font-semibold uppercase tracking-wider text-sky-100 mb-3">
              {countdownHeading}
            </p>
            <div
              className="grid grid-cols-4 gap-2 sm:gap-4 max-w-md mx-auto"
              role="timer"
              aria-live="off"
              aria-label={`Countdown for ${eventTitle}`}
            >
              {countdownUnits.map((unit) => (
                <div
                  key={unit.label}
                  className="bg-white/15 backdrop-blur-sm border border-white/25 rounded-xl px-2 py-3 sm:py-4"
                >
                  <div className="text-2xl sm:text-3xl font-bold tabular-nums leading-none">
                    {padTwo(unit.value)}
                  </div>
                  <div className="mt-1.5 text-[11px] sm:text-xs font-medium text-sky-100">
                    {unit.label}
                  </div>
                </div>
              ))}
            </div>
          </div>

          <div className="mt-9">
            {activeEvent ? (
              <button
                type="button"
                onClick={() => onRegisterEvent(activeEvent)}
                aria-label={`Register Now for ${eventTitle}`}
                className="inline-flex items-center justify-center bg-white text-indigo-600 hover:bg-indigo-50 font-semibold text-base px-8 py-3.5 rounded-lg shadow-lg transition-transform duration-150 active:scale-[0.98] cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
              >
                Register Now
              </button>
            ) : (
              <button
                type="button"
                onClick={onOpenCms}
                className="inline-flex items-center justify-center bg-white/90 text-indigo-700 hover:bg-white font-semibold text-base px-8 py-3.5 rounded-lg shadow-lg transition-transform duration-150 cursor-pointer"
              >
                Manage Events in CMS
              </button>
            )}
          </div>
        </div>
      </section>

      <section className="max-w-5xl mx-auto px-4 sm:px-6 -mt-10 relative z-10">
        <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
          {highlights.map(({ title, description, Icon }) => (
            <div
              key={title}
              className="bg-white rounded-xl p-6 card-shadow border border-slate-100 flex items-start gap-4"
            >
              <div className="w-11 h-11 rounded-lg bg-indigo-50 text-indigo-600 flex items-center justify-center shrink-0">
                <Icon className="w-5 h-5" aria-hidden="true" />
              </div>
              <div>
                <h2 className="text-base font-bold text-slate-900">{title}</h2>
                <p className="mt-1 text-sm text-slate-600 leading-relaxed">{description}</p>
              </div>
            </div>
          ))}
        </div>
      </section>
    </>
  );
}
