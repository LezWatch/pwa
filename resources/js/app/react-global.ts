import * as React from 'react';

// The design bundle reads window.React. ES imports are hoisted, so this has to
// live in its own module that design.ts imports before the bundle.
window.React = React;
