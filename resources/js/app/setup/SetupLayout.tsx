import { useLayoutEffect, useRef, type ReactNode } from 'react';
import logo from '../../../../docs/design/system/assets/Logos/lwtv-toaster.svg';
import { Button } from '../design';
import type { SetupStep } from '../router';
import { Progress } from '../ui/Progress';

export interface SetupLayoutProps {
    step: SetupStep;
    title: string;
    intro?: ReactNode;
    children: ReactNode;
    /** Sits just above Continue, e.g. A2's "N included · M excluded". */
    footer?: ReactNode;
    onContinue(): void;
    continueLabel?: string;
    continueDisabled?: boolean;
    /** Outline when the screen has its own main action, such as Install. */
    continueVariant?: 'solid' | 'outline';
    /** Off once setup is done: a settings visit isn't a step of setup. */
    showProgress?: boolean;
    /** Moves focus to the heading when the screen appears, so a screen reader hears where it is. */
    focusTitle?: boolean;
}

export function SetupLayout({
    step,
    title,
    intro,
    children,
    footer,
    onContinue,
    continueLabel = 'Continue',
    continueDisabled = false,
    continueVariant = 'solid',
    showProgress = true,
    focusTitle = false,
}: SetupLayoutProps) {
    const heading = useRef<HTMLHeadingElement>(null);
    // A layout effect, so focus moves in the same commit that shows the screen.
    useLayoutEffect(() => {
        if (focusTitle) heading.current?.focus();
    }, [focusTitle]);
    return (
        <main className="lw-app-setup">
            <header className="lw-app-setup__top">
                {step === 1 ? <img className="lw-app-setup__logo" src={logo} alt="LezWatch.TV" /> : null}
                {showProgress ? <Progress step={step} /> : null}
            </header>
            <h1 ref={heading} tabIndex={focusTitle ? -1 : undefined}>
                {title}
            </h1>
            {intro ? <p className="lw-app-setup__intro">{intro}</p> : null}
            {children}
            <div className="lw-app-setup__foot">
                {footer ? <p className="lw-app-setup__footer">{footer}</p> : null}
                <Button variant={continueVariant} onClick={onContinue} disabled={continueDisabled}>
                    {continueLabel}
                </Button>
            </div>
        </main>
    );
}
