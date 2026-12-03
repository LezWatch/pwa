// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, expect, it } from 'vitest';
import { Button, Field } from './design';

afterEach(cleanup);

it('renders the design system Button as a styled button', () => {
    render(<Button>Go</Button>);
    const button = screen.getByRole('button', { name: 'Go' });
    expect(button.tagName).toBe('BUTTON');
    expect(button.classList.contains('lw-btn')).toBe(true);
});

it('renders Field kind="select" with its options', () => {
    render(<Field id="c" label="Country" kind="select" options={['A', 'B']} />);
    const select = screen.getByLabelText('Country');
    expect(select.tagName).toBe('SELECT');
    expect(select.querySelectorAll('option')).toHaveLength(2);
});
