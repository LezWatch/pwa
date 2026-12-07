import type { ReactNode } from 'react';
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
    /** Off once setup is done: a settings visit isn't a step of setup. */
    showProgress?: boolean;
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
    showProgress = true,
}: SetupLayoutProps) {
    return (
        <main className="lw-app-setup">
            <header className="lw-app-setup__top">
                {step === 1 ? <img className="lw-app-setup__logo" src={logo} alt="LezWatch.TV" /> : null}
                {showProgress ? <Progress step={step} /> : null}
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
