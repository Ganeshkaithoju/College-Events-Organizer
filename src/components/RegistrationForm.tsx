import { FormEvent, useEffect, useState } from 'react';
import { AlertCircle, CalendarCheck, Check, Loader2, X } from 'lucide-react';
import {
  DIETARY_OPTIONS,
  EVENT_OPTIONS,
  TSHIRT_SIZES,
  YEAR_OPTIONS,
  formatEventDateRange,
  formatShortEventDate,
} from '../data/eventContent';
import {
  DuplicateRegistrationError,
  buildDeterministicRegistrationId,
  submitRegistrationToFirestore,
} from '../lib/firestoreDb';
import { EventRecord, RegistrationPayload } from '../types/event';
import ConfirmationView from './ConfirmationView';

interface RegistrationFormProps {
  activeEvent?: EventRecord | null;
  selectionNonce?: number;
  onRegistrationComplete: () => void;
  onErrorToast: (message: string) => void;
}

const EMAIL_REGEX = /^[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}$/;

type FieldName =
  | 'name'
  | 'email'
  | 'phone'
  | 'college'
  | 'year'
  | 'department'
  | 'events'
  | 'tshirt'
  | 'dietary'
  | 'consent';

export default function RegistrationForm({
  activeEvent,
  selectionNonce = 0,
  onRegistrationComplete,
  onErrorToast,
}: RegistrationFormProps) {
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [college, setCollege] = useState('');
  const [year, setYear] = useState('');
  const [department, setDepartment] = useState('');
  const [events, setEvents] = useState<string[]>([]);
  const [tshirt, setTshirt] = useState('');
  const [dietary, setDietary] = useState('None');
  const [requirements, setRequirements] = useState('');
  const [referral, setReferral] = useState('');
  const [consent, setConsent] = useState(false);

  const [touched, setTouched] = useState<Partial<Record<FieldName, boolean>>>({});
  const [submitValidationMsg, setSubmitValidationMsg] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [submittedData, setSubmittedData] = useState<RegistrationPayload | null>(null);
  const [showTermsModal, setShowTermsModal] = useState(false);

  // When a visitor clicks "Register Now" on a specific event card, reopen the form bound to that event
  useEffect(() => {
    if (selectionNonce > 0) {
      setSubmittedData(null);
      setSubmitValidationMsg('');
    }
  }, [selectionNonce]);

  const validateField = (field: FieldName): string => {
    switch (field) {
      case 'name':
        return name.trim().length >= 2 ? '' : 'Please enter your full name.';
      case 'email':
        if (!email.trim()) return 'Email address is required.';
        return EMAIL_REGEX.test(email.trim())
          ? ''
          : 'Please enter a valid email address.';
      case 'phone': {
        const digits = phone.replace(/\D/g, '');
        if (!digits) return 'Phone number is required.';
        return /^\d{10,13}$/.test(digits)
          ? ''
          : 'Enter a valid 10–13 digit phone number.';
      }
      case 'college':
        return college.trim().length > 0 ? '' : 'College or institution name is required.';
      case 'year':
        return year ? '' : 'Please select your year of study.';
      case 'department':
        return department.trim().length > 0 ? '' : 'Department is required.';
      case 'events':
        return events.length > 0 ? '' : 'Select at least one track.';
      case 'tshirt':
        return tshirt ? '' : 'Please choose a T-shirt size.';
      case 'dietary':
        return dietary ? '' : 'Please select a dietary preference.';
      case 'consent':
        return consent ? '' : 'You must agree to the Terms & Privacy Policy.';
      default:
        return '';
    }
  };

  const getFieldError = (field: FieldName): string => {
    if (!touched[field]) return '';
    return validateField(field);
  };

  const handleBlur = (field: FieldName) => {
    setTouched((prev) => ({ ...prev, [field]: true }));
  };

  const toggleEvent = (eventOption: string) => {
    setEvents((prev) =>
      prev.includes(eventOption)
        ? prev.filter((item) => item !== eventOption)
        : [...prev, eventOption]
    );
    setTouched((prev) => ({ ...prev, events: true }));
    setSubmitValidationMsg('');
  };

  const isEmailValid = EMAIL_REGEX.test(email.trim());

  const handleSubmit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setSubmitValidationMsg('');

    if (!activeEvent) {
      onErrorToast('No active event is currently open for registration.');
      return;
    }

    const requiredFields: FieldName[] = [
      'name',
      'email',
      'phone',
      'college',
      'year',
      'department',
      'events',
      'tshirt',
      'dietary',
      'consent',
    ];

    const allTouched: Partial<Record<FieldName, boolean>> = {};
    const invalidLabels: string[] = [];
    const labelMap: Record<FieldName, string> = {
      name: 'Full Name',
      email: 'Email Address',
      phone: 'Phone Number',
      college: 'College / Institution',
      year: 'Year of Study',
      department: 'Department',
      events: 'Tracks Interested',
      tshirt: 'T-Shirt Size',
      dietary: 'Dietary Preference',
      consent: 'Terms & Privacy Policy',
    };

    for (const field of requiredFields) {
      allTouched[field] = true;
      if (validateField(field)) {
        invalidLabels.push(labelMap[field]);
      }
    }
    setTouched(allTouched);

    if (invalidLabels.length > 0 || !consent) {
      setSubmitValidationMsg(
        `Please complete the required fields: ${invalidLabels.join(', ')}.`
      );
      window.setTimeout(() => {
        const firstInvalid = document.querySelector(
          '#registration-section [aria-invalid="true"], #registration-section .border-\\[\\#EF4444\\]'
        );
        if (firstInvalid instanceof HTMLElement) {
          firstInvalid.scrollIntoView({ behavior: 'smooth', block: 'center' });
          firstInvalid.focus?.();
        }
      }, 20);
      return;
    }

    const payload: RegistrationPayload = {
      eventId: activeEvent.id,
      eventName: activeEvent.name,
      name: name.trim(),
      email: email.trim(),
      phone: phone.trim(),
      college: college.trim(),
      year,
      department: department.trim(),
      events,
      tshirt,
      dietary,
      requirements: requirements.trim(),
      referral: referral.trim(),
      timestamp: new Date().toISOString(),
    };

    setIsSubmitting(true);

    try {
      const deterministicRegId = buildDeterministicRegistrationId(
        payload.eventId,
        payload.email
      );

      // 1. Send to backend webhook first, which validates, checks duplicates,
      // and waits for n8n confirmation (email, sheets, slack) before returning 200.
      const response = await fetch('/api/webhook/event-register', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ ...payload, registrationId: deterministicRegId }),
      });

      const webhookJson = (await response.json().catch(() => null)) as {
        registrationId?: string;
        emailSent?: boolean;
        duplicate?: boolean;
        message?: string;
        errors?: string[];
      } | null;

      if (!response.ok) {
        const detail =
          webhookJson?.errors?.[0] ||
          webhookJson?.message ||
          `HTTP ${response.status}`;
        if (response.status === 409 || webhookJson?.duplicate) {
          throw new DuplicateRegistrationError(detail);
        }
        throw new Error(detail);
      }

      // 2. Persist unique (email, event) registration in Firestore after n8n confirms.
      await submitRegistrationToFirestore(
        payload,
        'public-form',
        deterministicRegId
      );

      onRegistrationComplete();
      setSubmittedData(payload);
      window.setTimeout(() => {
        document
          .getElementById('registration-section')
          ?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }, 50);
    } catch (err: unknown) {
      const msg =
        err instanceof Error && err.message
          ? err.message
          : 'Submission failed. Please try again.';
      if (err instanceof DuplicateRegistrationError) {
        setSubmitValidationMsg(msg);
      }
      onErrorToast(msg);
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleReturnToTop = () => {
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const inputBaseClass =
    'w-full rounded-lg border px-3.5 py-2.5 text-sm text-slate-900 bg-white placeholder:text-slate-400 transition-colors focus:outline-none focus:ring-2 focus:ring-indigo-600/20';

  const getInputBorderClass = (field: FieldName) => {
    if (getFieldError(field)) {
      return 'border-[#EF4444] focus:border-[#EF4444]';
    }
    return 'border-slate-300 focus:border-indigo-600';
  };

  return (
    <section
      id="registration-section"
      className="max-w-3xl mx-auto px-4 sm:px-6 pt-12 pb-20"
    >
      <div className="bg-white rounded-xl p-6 sm:p-10 card-shadow border border-slate-100">
        {submittedData ? (
          <ConfirmationView
            registration={submittedData}
            activeEvent={activeEvent}
            onReturnToTop={handleReturnToTop}
          />
        ) : !activeEvent ? (
          <div className="text-center py-8">
            <h2 className="text-2xl font-bold text-slate-900">
              Registrations Currently Closed
            </h2>
            <p className="mt-2 text-slate-600 text-sm max-w-md mx-auto">
              There are no active events open for registration right now. Check back soon when new
              events are published.
            </p>
          </div>
        ) : (
          <>
            <div className="mb-8">
              <div className="mb-4 inline-flex flex-wrap items-center gap-2 px-3.5 py-2 rounded-lg bg-indigo-50 border border-indigo-200 text-indigo-800 text-xs font-semibold">
                <CalendarCheck className="w-4 h-4 text-indigo-600 shrink-0" aria-hidden="true" />
                <span>Registering for: {activeEvent.name}</span>
                <span className="text-indigo-500 font-normal">
                  · {formatEventDateRange(activeEvent.startDate, activeEvent.endDate)} · Closes{' '}
                  {formatShortEventDate(activeEvent.regCloseDate)}
                </span>
              </div>
              <h2 className="text-2xl sm:text-3xl font-bold text-slate-900 tracking-tight">
                Secure Your Spot
              </h2>
              <p className="mt-2 text-slate-600 text-base">
                Fill in your details below. Your selected event is automatically attached to your
                pass.
              </p>
            </div>

            <form onSubmit={handleSubmit} noValidate className="space-y-6">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                {/* 1. Full Name */}
                <div>
                  <label
                    htmlFor="reg-name"
                    className="block text-sm font-semibold text-slate-800 mb-1.5"
                  >
                    Full Name <span className="text-[#EF4444]">*</span>
                  </label>
                  <input
                    id="reg-name"
                    type="text"
                    required
                    placeholder="Jane Doe"
                    value={name}
                    onChange={(e) => {
                      setName(e.target.value);
                      setSubmitValidationMsg('');
                    }}
                    onBlur={() => handleBlur('name')}
                    aria-invalid={Boolean(getFieldError('name'))}
                    aria-describedby={getFieldError('name') ? 'reg-name-error' : undefined}
                    className={`${inputBaseClass} ${getInputBorderClass('name')}`}
                  />
                  {getFieldError('name') && (
                    <p id="reg-name-error" className="mt-1.5 text-xs font-medium text-[#EF4444]">
                      {getFieldError('name')}
                    </p>
                  )}
                </div>

                {/* 2. Email Address */}
                <div>
                  <label
                    htmlFor="reg-email"
                    className="block text-sm font-semibold text-slate-800 mb-1.5"
                  >
                    Email Address <span className="text-[#EF4444]">*</span>
                  </label>
                  <div className="relative">
                    <input
                      id="reg-email"
                      type="email"
                      required
                      placeholder="jane.doe@college.edu"
                      value={email}
                      onChange={(e) => {
                        setEmail(e.target.value);
                        setSubmitValidationMsg('');
                      }}
                      onBlur={() => handleBlur('email')}
                      aria-invalid={Boolean(getFieldError('email'))}
                      aria-describedby={getFieldError('email') ? 'reg-email-error' : undefined}
                      className={`${inputBaseClass} pr-10 ${getInputBorderClass('email')}`}
                    />
                    {isEmailValid && (
                      <span
                        className="absolute inset-y-0 right-3 flex items-center text-[#10B981]"
                        aria-label="Valid email format"
                      >
                        <Check className="w-4 h-4 stroke-[2.5]" aria-hidden="true" />
                      </span>
                    )}
                  </div>
                  {getFieldError('email') && (
                    <p id="reg-email-error" className="mt-1.5 text-xs font-medium text-[#EF4444]">
                      {getFieldError('email')}
                    </p>
                  )}
                </div>

                {/* 3. Phone Number */}
                <div>
                  <label
                    htmlFor="reg-phone"
                    className="block text-sm font-semibold text-slate-800 mb-1.5"
                  >
                    Phone Number <span className="text-[#EF4444]">*</span>
                  </label>
                  <input
                    id="reg-phone"
                    type="tel"
                    required
                    placeholder="+91 98765 43210"
                    value={phone}
                    onChange={(e) => {
                      setPhone(e.target.value);
                      setSubmitValidationMsg('');
                    }}
                    onBlur={() => handleBlur('phone')}
                    aria-invalid={Boolean(getFieldError('phone'))}
                    aria-describedby={getFieldError('phone') ? 'reg-phone-error' : undefined}
                    className={`${inputBaseClass} ${getInputBorderClass('phone')}`}
                  />
                  {getFieldError('phone') && (
                    <p id="reg-phone-error" className="mt-1.5 text-xs font-medium text-[#EF4444]">
                      {getFieldError('phone')}
                    </p>
                  )}
                </div>

                {/* 4. College / Institution */}
                <div>
                  <label
                    htmlFor="reg-college"
                    className="block text-sm font-semibold text-slate-800 mb-1.5"
                  >
                    College / Institution <span className="text-[#EF4444]">*</span>
                  </label>
                  <input
                    id="reg-college"
                    type="text"
                    required
                    placeholder="National Institute of Technology"
                    value={college}
                    onChange={(e) => {
                      setCollege(e.target.value);
                      setSubmitValidationMsg('');
                    }}
                    onBlur={() => handleBlur('college')}
                    aria-invalid={Boolean(getFieldError('college'))}
                    aria-describedby={
                      getFieldError('college') ? 'reg-college-error' : undefined
                    }
                    className={`${inputBaseClass} ${getInputBorderClass('college')}`}
                  />
                  {getFieldError('college') && (
                    <p id="reg-college-error" className="mt-1.5 text-xs font-medium text-[#EF4444]">
                      {getFieldError('college')}
                    </p>
                  )}
                </div>

                {/* 5. Year of Study */}
                <div>
                  <label
                    htmlFor="reg-year"
                    className="block text-sm font-semibold text-slate-800 mb-1.5"
                  >
                    Year of Study <span className="text-[#EF4444]">*</span>
                  </label>
                  <select
                    id="reg-year"
                    required
                    value={year}
                    onChange={(e) => {
                      setYear(e.target.value);
                      setSubmitValidationMsg('');
                    }}
                    onBlur={() => handleBlur('year')}
                    aria-invalid={Boolean(getFieldError('year'))}
                    aria-describedby={getFieldError('year') ? 'reg-year-error' : undefined}
                    className={`${inputBaseClass} ${getInputBorderClass('year')}`}
                  >
                    <option value="">Select year of study</option>
                    {YEAR_OPTIONS.map((option) => (
                      <option key={option} value={option}>
                        {option}
                      </option>
                    ))}
                  </select>
                  {getFieldError('year') && (
                    <p id="reg-year-error" className="mt-1.5 text-xs font-medium text-[#EF4444]">
                      {getFieldError('year')}
                    </p>
                  )}
                </div>

                {/* 6. Department */}
                <div>
                  <label
                    htmlFor="reg-department"
                    className="block text-sm font-semibold text-slate-800 mb-1.5"
                  >
                    Department <span className="text-[#EF4444]">*</span>
                  </label>
                  <input
                    id="reg-department"
                    type="text"
                    required
                    placeholder="Computer Science & Engineering"
                    value={department}
                    onChange={(e) => {
                      setDepartment(e.target.value);
                      setSubmitValidationMsg('');
                    }}
                    onBlur={() => handleBlur('department')}
                    aria-invalid={Boolean(getFieldError('department'))}
                    aria-describedby={
                      getFieldError('department') ? 'reg-department-error' : undefined
                    }
                    className={`${inputBaseClass} ${getInputBorderClass('department')}`}
                  />
                  {getFieldError('department') && (
                    <p
                      id="reg-department-error"
                      className="mt-1.5 text-xs font-medium text-[#EF4444]"
                    >
                      {getFieldError('department')}
                    </p>
                  )}
                </div>
              </div>

              {/* 7. Tracks Interested (multi-checkbox group) */}
              <div>
                <fieldset
                  aria-invalid={Boolean(getFieldError('events'))}
                  aria-describedby={getFieldError('events') ? 'reg-events-error' : undefined}
                >
                  <legend className="block text-sm font-semibold text-slate-800 mb-2.5">
                    Tracks Interested <span className="text-[#EF4444]">*</span>
                  </legend>
                  <div
                    className={`grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-3 p-3.5 rounded-lg border ${
                      getFieldError('events')
                        ? 'border-[#EF4444] bg-red-50/30'
                        : 'border-slate-200 bg-slate-50/50'
                    }`}
                  >
                    {EVENT_OPTIONS.map((eventOption) => {
                      const checked = events.includes(eventOption);
                      const id = `event-${eventOption.toLowerCase().replace(/[^a-z0-9]/g, '-')}`;
                      return (
                        <label
                          key={eventOption}
                          htmlFor={id}
                          className={`flex items-center gap-2.5 px-3 py-2 rounded-lg border text-sm font-medium cursor-pointer transition-colors ${
                            checked
                              ? 'border-indigo-600 bg-indigo-50 text-indigo-800'
                              : 'border-slate-200 bg-white text-slate-700 hover:border-slate-300'
                          }`}
                        >
                          <input
                            id={id}
                            type="checkbox"
                            checked={checked}
                            onChange={() => toggleEvent(eventOption)}
                            onBlur={() => handleBlur('events')}
                            className="w-4 h-4 rounded text-indigo-600 border-slate-300 focus:ring-indigo-600"
                          />
                          <span>{eventOption}</span>
                        </label>
                      );
                    })}
                  </div>
                </fieldset>
                {getFieldError('events') && (
                  <p id="reg-events-error" className="mt-1.5 text-xs font-medium text-[#EF4444]">
                    {getFieldError('events')}
                  </p>
                )}
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                {/* 8. T-Shirt Size */}
                <div>
                  <fieldset
                    aria-invalid={Boolean(getFieldError('tshirt'))}
                    aria-describedby={getFieldError('tshirt') ? 'reg-tshirt-error' : undefined}
                  >
                    <legend className="block text-sm font-semibold text-slate-800 mb-2.5">
                      T-Shirt Size <span className="text-[#EF4444]">*</span>
                    </legend>
                    <div
                      className={`flex flex-wrap gap-2.5 p-2 rounded-lg border ${
                        getFieldError('tshirt') ? 'border-[#EF4444]' : 'border-transparent'
                      }`}
                    >
                      {TSHIRT_SIZES.map((size) => {
                        const selected = tshirt === size;
                        const id = `tshirt-${size}`;
                        return (
                          <label
                            key={size}
                            htmlFor={id}
                            className={`flex items-center justify-center min-w-[48px] px-3.5 py-2 rounded-lg border text-sm font-semibold cursor-pointer transition-colors ${
                              selected
                                ? 'border-indigo-600 bg-indigo-600 text-white'
                                : 'border-slate-300 bg-white text-slate-700 hover:border-indigo-400'
                            }`}
                          >
                            <input
                              id={id}
                              type="radio"
                              name="tshirt-size"
                              value={size}
                              checked={selected}
                              onChange={(e) => {
                                setTshirt(e.target.value);
                                setTouched((prev) => ({ ...prev, tshirt: true }));
                                setSubmitValidationMsg('');
                              }}
                              onBlur={() => handleBlur('tshirt')}
                              className="sr-only"
                            />
                            <span>{size}</span>
                          </label>
                        );
                      })}
                    </div>
                  </fieldset>
                  {getFieldError('tshirt') && (
                    <p id="reg-tshirt-error" className="mt-1.5 text-xs font-medium text-[#EF4444]">
                      {getFieldError('tshirt')}
                    </p>
                  )}
                </div>

                {/* 9. Dietary Preference */}
                <div>
                  <label
                    htmlFor="reg-dietary"
                    className="block text-sm font-semibold text-slate-800 mb-1.5"
                  >
                    Dietary Preference <span className="text-[#EF4444]">*</span>
                  </label>
                  <select
                    id="reg-dietary"
                    required
                    value={dietary}
                    onChange={(e) => {
                      setDietary(e.target.value);
                      setSubmitValidationMsg('');
                    }}
                    onBlur={() => handleBlur('dietary')}
                    aria-invalid={Boolean(getFieldError('dietary'))}
                    aria-describedby={getFieldError('dietary') ? 'reg-dietary-error' : undefined}
                    className={`${inputBaseClass} ${getInputBorderClass('dietary')}`}
                  >
                    {DIETARY_OPTIONS.map((option) => (
                      <option key={option} value={option}>
                        {option}
                      </option>
                    ))}
                  </select>
                  {getFieldError('dietary') && (
                    <p id="reg-dietary-error" className="mt-1.5 text-xs font-medium text-[#EF4444]">
                      {getFieldError('dietary')}
                    </p>
                  )}
                </div>
              </div>

              {/* 10. Special Requirements */}
              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <label
                    htmlFor="reg-requirements"
                    className="block text-sm font-semibold text-slate-800"
                  >
                    Special Requirements <span className="text-slate-400 font-normal">(Optional)</span>
                  </label>
                  <span
                    className="text-xs font-medium text-slate-500 tabular-nums"
                    aria-live="polite"
                  >
                    {requirements.length}/300
                  </span>
                </div>
                <textarea
                  id="reg-requirements"
                  rows={3}
                  maxLength={300}
                  placeholder="Accessibility needs, hardware setup requests, or allergy details..."
                  value={requirements}
                  onChange={(e) => setRequirements(e.target.value.slice(0, 300))}
                  aria-describedby="reg-requirements-counter"
                  className={`${inputBaseClass} border-slate-300 focus:border-indigo-600 resize-y`}
                />
                <span id="reg-requirements-counter" className="sr-only">
                  {requirements.length} of 300 characters used
                </span>
              </div>

              {/* 11. Referral Code */}
              <div>
                <label
                  htmlFor="reg-referral"
                  className="block text-sm font-semibold text-slate-800 mb-1.5"
                >
                  Referral Code <span className="text-slate-400 font-normal">(Optional)</span>
                </label>
                <input
                  id="reg-referral"
                  type="text"
                  placeholder="e.g. CAMPUS25"
                  value={referral}
                  onChange={(e) => setReferral(e.target.value)}
                  className={`${inputBaseClass} border-slate-300 focus:border-indigo-600`}
                />
              </div>

              {/* 12. Consent checkbox */}
              <div>
                <label
                  htmlFor="reg-consent"
                  className="flex items-start gap-3 cursor-pointer"
                >
                  <input
                    id="reg-consent"
                    type="checkbox"
                    checked={consent}
                    onChange={(e) => {
                      setConsent(e.target.checked);
                      setTouched((prev) => ({ ...prev, consent: true }));
                      setSubmitValidationMsg('');
                    }}
                    onBlur={() => handleBlur('consent')}
                    aria-invalid={Boolean(getFieldError('consent'))}
                    aria-describedby={getFieldError('consent') ? 'reg-consent-error' : undefined}
                    className="mt-0.5 w-4 h-4 rounded text-indigo-600 border-slate-300 focus:ring-indigo-600"
                  />
                  <span className="text-sm text-slate-700 leading-snug">
                    I agree to the{' '}
                    <button
                      type="button"
                      onClick={(e) => {
                        e.preventDefault();
                        setShowTermsModal(true);
                      }}
                      aria-label="Read Terms and Privacy Policy"
                      className="text-indigo-600 hover:text-indigo-800 underline underline-offset-2 font-medium cursor-pointer"
                    >
                      Terms &amp; Privacy Policy
                    </button>
                  </span>
                </label>
                {getFieldError('consent') && (
                  <p id="reg-consent-error" className="mt-1.5 text-xs font-medium text-[#EF4444]">
                    {getFieldError('consent')}
                  </p>
                )}
              </div>

              {submitValidationMsg && (
                <div
                  role="alert"
                  className="flex items-start gap-2.5 p-3.5 rounded-lg bg-red-50 border border-red-200 text-xs font-medium text-[#EF4444]"
                >
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
                  <span>{submitValidationMsg}</span>
                </div>
              )}

              <div className="pt-2">
                <button
                  type="submit"
                  disabled={!consent || isSubmitting}
                  aria-label={`Complete registration for ${activeEvent.name}`}
                  className="w-full md:w-auto md:min-w-[240px] inline-flex items-center justify-center gap-2 bg-indigo-600 hover:bg-indigo-700 text-white font-semibold text-base px-8 py-3.5 rounded-lg shadow-sm transition-colors disabled:opacity-60 disabled:cursor-not-allowed cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-600"
                >
                  {isSubmitting ? (
                    <>
                      <Loader2 className="w-5 h-5 animate-spin" aria-hidden="true" />
                      <span>Submitting...</span>
                    </>
                  ) : (
                    <span>Complete Registration</span>
                  )}
                </button>
              </div>
            </form>
          </>
        )}
      </div>

      {showTermsModal && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="terms-modal-title"
        >
          <div className="bg-white rounded-xl max-w-lg w-full p-6 card-shadow border border-slate-200">
            <div className="flex items-center justify-between pb-3 border-b border-slate-200">
              <h3 id="terms-modal-title" className="text-lg font-bold text-slate-900">
                Terms &amp; Privacy Policy — {activeEvent?.name || 'College Events Portal'}
              </h3>
              <button
                type="button"
                onClick={() => setShowTermsModal(false)}
                aria-label="Close Terms and Privacy Policy modal"
                className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 cursor-pointer"
              >
                <X className="w-5 h-5" aria-hidden="true" />
              </button>
            </div>
            <div className="mt-4 space-y-3 text-sm text-slate-600 leading-relaxed max-h-72 overflow-y-auto">
              <p>
                By registering for {activeEvent?.name || 'this event'}, you confirm that your
                academic and contact details are accurate for campus check-in badge issuance.
              </p>
              <p>
                Your registration details (enrolled event, name, email, phone, college, track
                selections, T-shirt size, and dietary preferences) are used solely to coordinate
                event seating, workshop materials, hospitality logistics, and official updates.
              </p>
              <p>
                Attendees are expected to adhere to the Campus Code of Conduct throughout the event
                at {activeEvent?.venue || 'Main Auditorium, Block A'} and adjacent labs.
              </p>
            </div>
            <div className="mt-6 flex justify-end gap-3">
              <button
                type="button"
                onClick={() => {
                  setConsent(true);
                  setShowTermsModal(false);
                }}
                aria-label="Agree and close terms modal"
                className="px-4 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-semibold cursor-pointer"
              >
                Agree &amp; Close
              </button>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
