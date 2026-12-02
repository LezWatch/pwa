export interface ProgressProps {
    step: 1 | 2 | 3 | 4;
}

export function Progress({ step }: ProgressProps) {
    return (
        <div className="lw-app-progress">
            <p className="lw-app-progress__text">Step {step} of 4</p>
            <div
                className="lw-app-progress__bar"
                role="progressbar"
                aria-label="Setup progress"
                aria-valuemin={1}
                aria-valuemax={4}
                aria-valuenow={step}
                aria-valuetext={`Step ${step} of 4`}
            >
                <div className="lw-app-progress__fill" style={{ width: `${(step / 4) * 100}%` }} />
            </div>
        </div>
    );
}
