export function route(
    url: string,
    method: string,
    adminPath: string | null,
    origin: string,
    staticFiles?: string[],
): 'shell' | 'data' | 'static' | 'network';
