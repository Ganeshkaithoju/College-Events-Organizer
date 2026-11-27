import { ArrowUp, CalendarPlus, Share2 } from 'lucide-react';
import { formatEventDateRange } from '../data/eventContent';
import { EventRecord, RegistrationPayload } from '../types/event';

interface ConfirmationViewProps {
  registration: RegistrationPayload;
  activeEvent?: EventRecord | null;
  onReturnToTop: () => void;
}

function toCalendarDateToken(ymd: string, timeToken: string): string {
  return `${ymd.replace(/-/g, '')}T${timeToken}`;
}

export default function ConfirmationView({
  registration,
  activeEvent,
  onReturnToTop,
}: ConfirmationViewProps) {
  const eventTitle =
    registration.eventName || activeEvent?.name || 'College Summit Event';
  const startToken = activeEvent
    ? toCalendarDateToken(activeEvent.startDate, '090000')
    : '20261201T090000';
  const endToken = activeEvent
    ? toCalendarDateToken(activeEvent.endDate, '210000')
    : '20261203T210000';
  const dateLabel = activeEvent
    ? formatEventDateRange(activeEvent.startDate, activeEvent.endDate)
    : 'Upcoming Schedule';
  const eventVenue = activeEvent?.venue || 'Main Auditorium, Block A';

  const calendarParams = new URLSearchParams({
    action: 'TEMPLATE',
    text: eventTitle,
    dates: `${startToken}/${endToken}`,
    details: `Registered attendee: ${registration.name}. Enrolled event: ${eventTitle}. Selected tracks: ${registration.events.join(', ')}. Event portal: https://college-events-organizer.vercel.app/`,
    location: eventVenue,
  });
  const googleCalendarUrl = `https://calendar.google.com/calendar/render?${calendarParams.toString()}`;

  const whatsappText = encodeURIComponent(
    `I just registered for ${eventTitle} (${dateLabel}, ${eventVenue})! Join me for ${registration.events.join(', ')}: https://college-events-organizer.vercel.app/`
  );
  const whatsappUrl = `https://wa.me/?text=${whatsappText}`;

  return (
    <div className="text-center py-4">
      <div className="flex justify-center mb-6 animate-checkmark-container">
        <svg
          className="w-24 h-24"
          viewBox="0 0 96 96"
          fill="none"
          xmlns="http://www.w3.org/2000/svg"
          role="img"
          aria-label="Registration Confirmed Checkmark"
        >
          <circle
            cx="48"
            cy="48"
            r="40"
            stroke="#10B981"
            strokeWidth="4"
            className="animate-checkmark-circle"
          />
          <path
            d="M31 49.5L42.5 61L66 36"
            stroke="#10B981"
            strokeWidth="5"
            strokeLinecap="round"
            strokeLinejoin="round"
            className="animate-checkmark-tick"
          />
        </svg>
      </div>

      <h2 className="text-2xl sm:text-3xl font-extrabold text-slate-900">
        You&apos;re Registered!
      </h2>

      <p className="mt-3 text-slate-600 text-base max-w-xl mx-auto leading-relaxed">
        Hi <span className="font-semibold text-slate-900">{registration.name}</span>, your
        registration for <span className="font-semibold text-indigo-700">{eventTitle}</span> is
        confirmed. Confirmation details have been recorded for{' '}
        <span className="font-semibold text-slate-900">{registration.email}</span>.
      </p>

      <div className="mt-8 text-left bg-slate-50 border border-slate-200 border-l-4 border-l-indigo-600 rounded-lg p-5 sm:p-6 max-w-xl mx-auto">
        <h3 className="text-sm font-bold text-slate-900 uppercase tracking-wider mb-4">
          Registration Summary
        </h3>
        <dl className="grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-3 text-sm">
          <div className="sm:col-span-2">
            <dt className="text-slate-500">Enrolled Event</dt>
            <dd className="font-bold text-indigo-700 mt-0.5">{eventTitle}</dd>
          </div>
          <div>
            <dt className="text-slate-500">Full Name</dt>
            <dd className="font-semibold text-slate-900 mt-0.5">{registration.name}</dd>
          </div>
          <div>
            <dt className="text-slate-500">Email Address</dt>
            <dd className="font-semibold text-slate-900 mt-0.5 break-all">
              {registration.email}
            </dd>
          </div>
          <div>
            <dt className="text-slate-500">College / Institution</dt>
            <dd className="font-semibold text-slate-900 mt-0.5">{registration.college}</dd>
          </div>
          <div>
            <dt className="text-slate-500">T-Shirt Size</dt>
            <dd className="font-semibold text-slate-900 mt-0.5">{registration.tshirt}</dd>
          </div>
          <div className="sm:col-span-2">
            <dt className="text-slate-500">Tracks Selected</dt>
            <dd className="font-semibold text-slate-800 mt-0.5">
              {registration.events.join(', ')}
            </dd>
          </div>
        </dl>
      </div>

      <div className="mt-8 flex flex-col sm:flex-row items-center justify-center gap-3">
        <a
          href={googleCalendarUrl}
          target="_blank"
          rel="noopener noreferrer"
          aria-label={`Add ${eventTitle} to Google Calendar`}
          className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-lg border border-indigo-600 text-indigo-600 hover:bg-indigo-50 font-semibold text-sm transition-colors"
        >
          <CalendarPlus className="w-4 h-4" aria-hidden="true" />
          <span>Add to Calendar</span>
        </a>
        <a
          href={whatsappUrl}
          target="_blank"
          rel="noopener noreferrer"
          aria-label={`Share ${eventTitle} on WhatsApp`}
          className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-semibold text-sm transition-colors"
        >
          <Share2 className="w-4 h-4" aria-hidden="true" />
          <span>Share on WhatsApp</span>
        </a>
      </div>

      <div className="mt-6">
        <button
          type="button"
          onClick={onReturnToTop}
          aria-label="Return to Event Details"
          className="inline-flex items-center gap-1.5 text-sm font-medium text-indigo-600 hover:text-indigo-800 underline underline-offset-4 cursor-pointer"
        >
          <ArrowUp className="w-4 h-4" aria-hidden="true" />
          <span>Return to Event Details</span>
        </button>
      </div>
    </div>
  );
}
