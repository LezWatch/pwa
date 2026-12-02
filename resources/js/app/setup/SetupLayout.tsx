import type { ReactNode } from 'react';
import logo from '../../../../docs/design/system/assets/Logos/lwtv-toaster.svg';
import { Button } from '../design';
import { Progress } from '../ui/Progress';

export interface SetupLayoutProps {
    step: 1 | 2 | 3 | 4;
    title: string;
    intro?: ReactNode;
    children: ReactNode;
    /** Sits just above Continue, e.g. A2's "N included · M excluded". */
    footer?: ReactNode;
    onContinue(): void;
    continueLabel?: string;
    continueDisabled?: boolean;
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
}: SetupLayoutProps) {
    return (
        <main className="lw-app-setup">
            <header className="lw-app-setup__top">
                {step === 1 ? <img className="lw-app-setup__logo" src={logo} alt="LezWatch.TV" /> : null}
                <Progress step={step} />
            </header>
            <h1>{title}</h1>
            {intro ? <p className="lw-app-setup__intro">{intro}</p> : null}
            {children}
            <div className="lw-app-setup__foot">
                {footer ? <p className="lw-app-setup__footer">{footer}</p> : null}
                <Button onClick={onContinue} disabled={continueDisabled}>
                    {continueLabel}
                </Button>
            </div>
        </main>
    );
}
