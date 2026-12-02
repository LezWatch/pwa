import { createContext, useContext } from 'react';

/** Screens pass anything their store or data calls throw to this. */
export const ReportContext = createContext<(error: unknown) => void>((error) => {
    throw error;
});

export const useReport = () => useContext(ReportContext);
