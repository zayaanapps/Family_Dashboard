import type {FamilyState} from '../types';

const WELCOME_PHOTO = `${import.meta.env.BASE_URL}assets/aistudio/file_00000000980c92a797c672339ea8b54f_1d9aee2c.png`;
const BIRTH_DATE = new Date(2025, 10, 12); // 12 November 2025

interface HomeDashboardProps {
  state: FamilyState;
  now: Date;
}

function calculateAge(
  birthDate: Date,
  currentDate: Date,
): {years: number; months: number; days: number} {
  const start = new Date(
    birthDate.getFullYear(),
    birthDate.getMonth(),
    birthDate.getDate(),
  );
  const end = new Date(
    currentDate.getFullYear(),
    currentDate.getMonth(),
    currentDate.getDate(),
  );

  if (end <= start) {
    return {years: 0, months: 0, days: 0};
  }

  let years = end.getFullYear() - start.getFullYear();
  let months = end.getMonth() - start.getMonth();
  let days = end.getDate() - start.getDate();

  if (days < 0) {
    const prevMonthDays = new Date(end.getFullYear(), end.getMonth(), 0).getDate();
    days += prevMonthDays;
    months -= 1;
  }

  if (months < 0) {
    months += 12;
    years -= 1;
  }

  return {years, months, days};
}

export function HomeDashboard({state, now}: HomeDashboardProps) {
  const {years, months, days} = calculateAge(BIRTH_DATE, now);

  return (
    <div className="-mx-2.5 -mt-2 flex flex-col sm:mx-auto sm:mt-0 sm:max-w-lg">
      <div className="w-full overflow-hidden bg-[#f6f1e4] sm:rounded-t-2xl sm:border sm:border-b-0 sm:border-line">
        <img
          src={WELCOME_PHOTO}
          alt={`${state.familyName} — Habibullah Zayaan`}
          className="block h-auto w-full object-contain object-top"
          referrerPolicy="no-referrer"
        />
      </div>

      <footer className="border-t border-b border-line bg-surface px-4 py-3.5 text-center sm:rounded-b-2xl sm:border">
        <h1 className="font-display text-lg font-semibold tracking-tight text-ink sm:text-xl">
          Habibullah Zayaan
        </h1>
        <p className="mt-1 text-xs font-medium text-ink-muted sm:text-sm">
          Birth: 12 November 2025
        </p>
        <p className="mt-0.5 text-xs font-semibold text-accent tabular-nums sm:text-sm">
          Age : {years} Y, {months} M &amp; {days} D
        </p>
      </footer>
    </div>
  );
}
