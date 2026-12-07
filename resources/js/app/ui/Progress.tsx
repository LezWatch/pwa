import type { SetupStep } from '../router';

const STEPS = 5;

export interface ProgressProps {
    step: SetupStep;
}

export function Progress({ step }: ProgressProps) {
    return (
        <div className="lw-app-progress">
            <p className="lw-app-progress__text">Step {step} of {STEPS}</p>
            <div
                className="lw-app-progress__bar"
                role="progressbar"
                aria-label="Setup progress"
                aria-valuemin={1}
                aria-valuemax={STEPS}
                aria-valuenow={step}
                aria-valuetext={`Step ${step} of ${STEPS}`}
            >
                <div className="lw-app-progress__fill" style={{ width: `${(step / STEPS) * 100}%` }} />
            </div>
        </div>
    );
}
