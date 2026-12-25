import { MOON_ICON_SPEC, SUN_ICON_SPEC } from '../../../styles/icons';

interface IconProps {
  readonly className?: string;
}

export function IconBack({ className }: IconProps) {
  return (
    <svg
      className={className}
      width="16"
      height="16"
      viewBox="0 0 16 16"
      fill="none"
      aria-hidden="true"
    >
      <path
        d="M10 3.5L5.5 8L10 12.5"
        stroke="currentColor"
        strokeWidth="1.65"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

export function IconRules({ className }: IconProps) {
  return (
    <svg
      className={className}
      width="18"
      height="18"
      viewBox="0 0 18 18"
      fill="none"
      aria-hidden="true"
    >
      <circle cx="9" cy="9" r="6.25" stroke="currentColor" strokeWidth="1.6" />
      <path
        d="M7.35 7.2C7.55 6.3 8.2 5.75 9.1 5.75C10.05 5.75 10.7 6.3 10.7 7.15C10.7 7.85 10.25 8.25 9.55 8.65C9.15 8.95 9 9.25 9 9.8"
        stroke="currentColor"
        strokeWidth="1.55"
        strokeLinecap="round"
      />
      <circle cx="9" cy="12.2" r="0.85" fill="currentColor" />
    </svg>
  );
}

export function IconRestart({ className }: IconProps) {
  return (
    <svg
      className={className}
      width="18"
      height="18"
      viewBox="0 0 18 18"
      fill="none"
      aria-hidden="true"
    >
      <path
        d="M14.5 9.1A5.5 5.5 0 1 1 12.85 5.2"
        stroke="currentColor"
        strokeWidth="1.6"
        strokeLinecap="round"
      />
      <path
        d="M13.1 2.75V5.55H10.3"
        stroke="currentColor"
        strokeWidth="1.6"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

export function IconSearch({ className }: IconProps) {
  return (
    <svg
      className={className}
      width="16"
      height="16"
      viewBox="0 0 18 18"
      fill="none"
      aria-hidden="true"
    >
      <circle cx="8.25" cy="8.25" r="5.25" stroke="currentColor" strokeWidth="1.65" />
      <path
        d="M12.3 12.3L15.5 15.5"
        stroke="currentColor"
        strokeWidth="1.75"
        strokeLinecap="round"
      />
    </svg>
  );
}

export function IconClose({ className }: IconProps) {
  return (
    <svg
      className={className}
      width="16"
      height="16"
      viewBox="0 0 16 16"
      fill="none"
      aria-hidden="true"
    >
      <path
        d="M4 4L12 12M12 4L4 12"
        stroke="currentColor"
        strokeWidth="1.75"
        strokeLinecap="round"
      />
    </svg>
  );
}

export function IconCheck({ className }: IconProps) {
  return (
    <svg
      className={className}
      width="14"
      height="14"
      viewBox="0 0 16 16"
      fill="none"
      aria-hidden="true"
    >
      <path
        d="M3.35 7.75L6.35 10.75L12.6 4.25"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

export function IconRevealMark({ className }: IconProps) {
  return (
    <svg
      className={className}
      width="14"
      height="14"
      viewBox="0 0 16 16"
      fill="none"
      aria-hidden="true"
    >
      <path
        d="M4.25 8H11.75"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
      />
    </svg>
  );
}

export function IconSun({ className }: IconProps) {
  return (
    <svg
      className={className}
      width={SUN_ICON_SPEC.size}
      height={SUN_ICON_SPEC.size}
      viewBox={SUN_ICON_SPEC.viewBox}
      fill="none"
      aria-hidden="true"
    >
      <circle
        cx={SUN_ICON_SPEC.cx}
        cy={SUN_ICON_SPEC.cy}
        r={SUN_ICON_SPEC.r}
        stroke="currentColor"
        strokeWidth={SUN_ICON_SPEC.strokeWidth}
      />
      <path
        d={SUN_ICON_SPEC.raysPath}
        stroke="currentColor"
        strokeWidth={SUN_ICON_SPEC.strokeWidth}
        strokeLinecap="round"
      />
    </svg>
  );
}

export function IconMoon({ className }: IconProps) {
  return (
    <svg
      className={className}
      width={MOON_ICON_SPEC.size}
      height={MOON_ICON_SPEC.size}
      viewBox={MOON_ICON_SPEC.viewBox}
      fill="none"
      aria-hidden="true"
    >
      <path
        d={MOON_ICON_SPEC.path}
        stroke="currentColor"
        strokeWidth={MOON_ICON_SPEC.strokeWidth}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

export function IconMultiplayer({ className }: IconProps) {
  return (
    <svg
      className={className}
      width="18"
      height="18"
      viewBox="0 0 18 18"
      fill="none"
      aria-hidden="true"
    >
      <circle cx="6.75" cy="5.85" r="2.45" stroke="currentColor" strokeWidth="1.6" />
      <path
        d="M2.4 14.5C2.75 11.95 4.5 10.45 6.75 10.45C9 10.45 10.75 11.95 11.1 14.5"
        stroke="currentColor"
        strokeWidth="1.6"
        strokeLinecap="round"
      />
      <circle cx="12.45" cy="6.45" r="1.95" stroke="currentColor" strokeWidth="1.6" />
      <path
        d="M11.8 10.85C13.6 11.05 15.2 12.25 15.6 14.5"
        stroke="currentColor"
        strokeWidth="1.6"
        strokeLinecap="round"
      />
    </svg>
  );
}

export function IconCopy({ className }: IconProps) {
  return (
    <svg
      className={className}
      width="15"
      height="15"
      viewBox="0 0 16 16"
      fill="none"
      aria-hidden="true"
    >
      <rect x="5.5" y="5.5" width="7.5" height="7.5" rx="1.6" stroke="currentColor" strokeWidth="1.45" />
      <path
        d="M10.5 5.5V4.2A1.2 1.2 0 0 0 9.3 3H4.2A1.2 1.2 0 0 0 3 4.2V9.3A1.2 1.2 0 0 0 4.2 10.5H5.5"
        stroke="currentColor"
        strokeWidth="1.45"
        strokeLinecap="round"
      />
    </svg>
  );
}
