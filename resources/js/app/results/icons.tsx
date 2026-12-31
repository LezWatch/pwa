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

export const MoonIcon = () => (
    <svg {...props}>
        <path d="M20 14.5A8 8 0 1 1 9.5 4a6.5 6.5 0 0 0 10.5 10.5z" />
    </svg>
);

export const TvIcon = () => (
    <svg {...props}>
        <rect x="3" y="7" width="18" height="13" rx="2" />
        <path d="M8 3l4 4 4-4" />
    </svg>
);

/** Bootstrap Icons "question-circle" (MIT, https://icons.getbootstrap.com/icons/question-circle/). */
export const HelpIcon = () => (
    <svg viewBox="0 0 16 16" width="24" height="24" fill="currentColor" aria-hidden focusable={false}>
        <path d="M8 15A7 7 0 1 1 8 1a7 7 0 0 1 0 14m0 1A8 8 0 1 0 8 0a8 8 0 0 0 0 16" />
        <path d="M5.255 5.786a.237.237 0 0 0 .241.247h.825c.138 0 .248-.113.266-.25.09-.656.54-1.134 1.342-1.134.686 0 1.314.343 1.314 1.168 0 .635-.374.927-.965 1.371-.673.489-1.206 1.06-1.168 1.987l.003.217a.25.25 0 0 0 .25.246h.811a.25.25 0 0 0 .25-.25v-.105c0-.718.273-.927 1.01-1.486.609-.463 1.244-.977 1.244-2.056 0-1.511-1.276-2.326-3.022-2.326-1.267 0-2.655.59-2.75 2.286m1.557 5.763c0 .533.425.927 1.01.927.609 0 1.028-.394 1.028-.927 0-.552-.42-.94-1.029-.94-.584 0-1.009.388-1.009.94" />
    </svg>
);

export const SearchIcon = () => (
    <svg {...props}>
        <circle cx="11" cy="11" r="7" />
        <path d="M20 20l-4-4" />
    </svg>
);

/** Bootstrap Icons "gear-fill" (MIT, https://icons.getbootstrap.com/icons/gear-fill/). */
export const SettingsIcon = () => (
    <svg viewBox="0 0 16 16" width="24" height="24" fill="currentColor" aria-hidden focusable={false}>
        <path d="M9.405 1.05c-.413-1.4-2.397-1.4-2.81 0l-.1.34a1.464 1.464 0 0 1-2.105.872l-.31-.17c-1.283-.698-2.686.705-1.987 1.987l.169.311c.446.82.023 1.841-.872 2.105l-.34.1c-1.4.413-1.4 2.397 0 2.81l.34.1a1.464 1.464 0 0 1 .872 2.105l-.17.31c-.698 1.283.705 2.686 1.987 1.987l.311-.169a1.464 1.464 0 0 1 2.105.872l.1.34c.413 1.4 2.397 1.4 2.81 0l.1-.34a1.464 1.464 0 0 1 2.105-.872l.31.17c1.283.698 2.686-.705 1.987-1.987l-.169-.311a1.464 1.464 0 0 1 .872-2.105l.34-.1c1.4-.413 1.4-2.397 0-2.81l-.34-.1a1.464 1.464 0 0 1-.872-2.105l.17-.31c.698-1.283-.705-2.686-1.987-1.987l-.311.169a1.464 1.464 0 0 1-2.105-.872zM8 10.93a2.929 2.929 0 1 1 0-5.86 2.929 2.929 0 0 1 0 5.858z" />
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

/** A box with an arrow leaving it: the link opens outside the app. */
export const ExternalLinkIcon = () => (
    <svg {...props}>
        <path d="M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5" />
    </svg>
);

export const XIcon = () => (
    <svg {...props}>
        <path d="M6 6l12 12M18 6L6 18" />
    </svg>
);

/** Bootstrap Icons "star-fill" (MIT, https://icons.getbootstrap.com/icons/star-fill/). */
export const StarFillIcon = ({ className, label }: { className?: string; label: string }) => (
    <svg viewBox="0 0 16 16" width="16" height="16" fill="currentColor" role="img" aria-label={label} className={className}>
        <title>{label}</title>
        <path d="M3.612 15.443c-.386.198-.824-.149-.746-.592l.83-4.73L.173 6.765c-.329-.314-.158-.888.283-.95l4.898-.696L7.538.792c.197-.39.73-.39.927 0l2.184 4.327 4.898.696c.441.062.612.636.282.95l-3.522 3.356.83 4.73c.078.443-.36.79-.746.592L8 13.187l-4.389 2.256z" />
    </svg>
);

/**
 * Bootstrap Icons "heart-fill" (MIT, https://icons.getbootstrap.com/icons/heart-fill/): a Show We
 * Love, with a label. Without one it's decoration, for a button whose text already says it.
 */
export const LoveIcon = ({ className, label }: { className?: string; label?: string }) => (
    <svg
        viewBox="0 0 16 16"
        width="16"
        height="16"
        fill="currentColor"
        role={label ? 'img' : undefined}
        aria-label={label}
        aria-hidden={label ? undefined : true}
        focusable={false}
        className={className}
    >
        {label ? <title>{label}</title> : null}
        <path fillRule="evenodd" d="M8 1.314C12.438-3.248 23.534 4.735 8 15-7.534 4.736 3.562-3.248 8 1.314" />
    </svg>
);

/**
 * Lucide "thumbs-up" (ISC, https://lucide.dev/icons/thumbs-up): the person's own Liked mark. Never
 * a heart, which is LezWatch.TV's "We love this show". Without a label it's decoration, for a
 * button whose text already says it.
 */
export const ThumbsUpIcon = ({ className, label }: { className?: string; label?: string }) => (
    <svg
        {...props}
        width={16}
        height={16}
        role={label ? 'img' : undefined}
        aria-label={label}
        aria-hidden={label ? undefined : true}
        className={className}
    >
        {label ? <title>{label}</title> : null}
        <path d="M7 10v12" />
        <path d="M15 5.88 14 10h5.83a2 2 0 0 1 1.92 2.56l-2.33 8A2 2 0 0 1 17.5 22H4a2 2 0 0 1-2-2v-8a2 2 0 0 1 2-2h2.76a2 2 0 0 0 1.79-1.11L12 2a3.13 3.13 0 0 1 3 3.88Z" />
    </svg>
);

/** Lucide "skull" (ISC, https://lucide.dev/icons/skull), with an accessible name. */
export const SkullIcon = ({ className, label }: { className?: string; label: string }) => (
    <svg
        viewBox="0 0 24 24"
        width="18"
        height="18"
        fill="none"
        stroke="currentColor"
        strokeWidth={2}
        strokeLinecap="round"
        strokeLinejoin="round"
        role="img"
        aria-label={label}
        className={className}
    >
        <title>{label}</title>
        <path d="m12.5 17-.5-1-.5 1h1z" />
        <path d="M15 22a1 1 0 0 0 1-1v-1a2 2 0 0 0 1.56-3.25 8 8 0 1 0-11.12 0A2 2 0 0 0 8 20v1a1 1 0 0 0 1 1z" />
        <circle cx="15" cy="12" r="1" />
        <circle cx="9" cy="12" r="1" />
    </svg>
);

export const BackIcon = () => (
    <svg {...props}>
        <path d="M15 6l-6 6 6 6" />
    </svg>
);

/** The watched mark: a green check in a circle, named so it is never color alone. */
export const WatchedIcon = ({ className, label }: { className?: string; label: string }) => (
    <svg viewBox="0 0 16 16" width="16" height="16" role="img" aria-label={label} className={className}>
        <title>{label}</title>
        <circle cx="8" cy="8" r="8" fill="currentColor" />
        <path d="M4.5 8.25l2.25 2.25 4.75-5" fill="none" stroke="#fff" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
);

export const CheckIcon = () => (
    <svg {...props} data-icon="check">
        <path d="M5 12l5 5 9-10" />
    </svg>
);

/** A streaming drop's mark on an On air card. */
export const PlayIcon = () => (
    <svg {...props} data-icon="play">
        <path d="M8 5.5v13l10.5-6.5z" />
    </svg>
);

/** Add to watch list, before the show is on it. */
export const BookmarkIcon = () => (
    <svg {...props} data-icon="bookmark">
        <path d="M6 4h12v16l-6-4-6 4z" />
    </svg>
);

/**
 * The viewer score's mark. Never a star or a heart, which are LezWatch.TV's own ratings, nor a
 * thumbs-up, which is the person's own Liked mark.
 */
export const PopcornIcon = () => (
    <svg {...props}>
        <path d="M6 10a2.5 2.5 0 0 1 2-4 3 3 0 0 1 4-2 3 3 0 0 1 4 2 2.5 2.5 0 0 1 2 4" />
        <path d="M5 10h14l-1.5 10h-11z" />
        <path d="M9.5 10l.5 10M14.5 10l-.5 10" />
    </svg>
);

export const LockIcon = () => (
    <svg {...props} width={16} height={16}>
        <rect x="5" y="11" width="14" height="10" rx="2" />
        <path d="M8 11V7a4 4 0 0 1 8 0v4" />
    </svg>
);

/** Tonight's Something new: two sparkles. */
export const SparkleIcon = () => (
    <svg {...props}>
        <path d="M12 3l1.8 4.6L18.5 9l-4.7 1.4L12 15l-1.8-4.6L5.5 9l4.7-1.4z" />
        <path d="M19 15l.8 2.2L22 18l-2.2.8L19 21l-.8-2.2L16 18l2.2-.8z" />
    </svg>
);

/** Tonight's A comfort rewatch: a mug of something warm. */
export const MugIcon = () => (
    <svg {...props}>
        <path d="M4 9h13v5a5 5 0 0 1-5 5H9a5 5 0 0 1-5-5z" />
        <path d="M17 10h1.5a2.5 2.5 0 0 1 0 5H17" />
        <path d="M8 3v3M12 3v3" />
    </svg>
);

/** Tonight's Surprise me: a die. */
export const DieIcon = () => (
    <svg {...props}>
        <rect x="3" y="3" width="18" height="18" rx="3" />
        <path d="M8 8h.01M16 8h.01M12 12h.01M8 16h.01M16 16h.01" strokeWidth={3} />
    </svg>
);
