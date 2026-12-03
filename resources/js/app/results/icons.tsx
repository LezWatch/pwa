const props = {
    viewBox: '0 0 24 24',
    width: 24,
    height: 24,
    fill: 'none',
    stroke: 'currentColor',
    strokeWidth: 2,
    strokeLinecap: 'round',
    strokeLinejoin: 'round',
    'aria-hidden': true,
    focusable: false,
} as const;

export const SlidersIcon = () => (
    <svg {...props}>
        <path d="M4 7h10M18 7h2M4 17h2M10 17h10" />
        <circle cx="16" cy="7" r="2" />
        <circle cx="8" cy="17" r="2" />
    </svg>
);

export const GlobeIcon = () => (
    <svg {...props}>
        <circle cx="12" cy="12" r="9" />
        <path d="M3 12h18M12 3c3 3 3 15 0 18M12 3c-3 3-3 15 0 18" />
    </svg>
);

export const TvIcon = () => (
    <svg {...props}>
        <rect x="3" y="7" width="18" height="13" rx="2" />
        <path d="M8 3l4 4 4-4" />
    </svg>
);

export const SearchIcon = () => (
    <svg {...props}>
        <circle cx="11" cy="11" r="7" />
        <path d="M20 20l-4-4" />
    </svg>
);

export const SettingsIcon = () => (
    <svg {...props}>
        <path d="M4 7h9M4 17h3M17 17h3" />
        <circle cx="16" cy="7" r="3" />
        <circle cx="10" cy="17" r="3" />
    </svg>
);

export const DownloadIcon = () => (
    <svg {...props}>
        <path d="M12 4v11M7 10l5 5 5-5M4 20h16" />
    </svg>
);

export const UploadIcon = () => (
    <svg {...props}>
        <path d="M12 15V4M7 9l5-5 5 5M4 20h16" />
    </svg>
);

export const TrashIcon = () => (
    <svg {...props}>
        <path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13" />
    </svg>
);

export const ChevronIcon = () => (
    <svg {...props}>
        <path d="M9 6l6 6-6 6" />
    </svg>
);

export const BackIcon = () => (
    <svg {...props}>
        <path d="M15 6l-6 6 6 6" />
    </svg>
);

export const CheckIcon = () => (
    <svg {...props}>
        <path d="M5 12l5 5 9-10" />
    </svg>
);

/** The viewer score's mark. Never a star or a heart: those are LezWatch.TV's own ratings. */
export const PopcornIcon = () => (
    <svg {...props}>
        <path d="M6 10a2.5 2.5 0 0 1 2-4 3 3 0 0 1 4-2 3 3 0 0 1 4 2 2.5 2.5 0 0 1 2 4" />
        <path d="M5 10h14l-1.5 10h-11z" />
        <path d="M9.5 10l.5 10M14.5 10l-.5 10" />
    </svg>
);
