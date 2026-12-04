// Solves the enroll puzzle off the main thread. pow.ts starts it, posts one
// {token, publicKey, difficulty}, and terminates it after the answer or a cancel.
import { search } from './pow-search';

type Job = { token: string; publicKey: string; difficulty: number };

self.addEventListener('message', (event: MessageEvent<Job>) => {
    const { token, publicKey, difficulty } = event.data;
    // A rejected promise never fires the Worker's error event, so failure is posted too:
    // pow.ts then solves on the main thread.
    search(token, publicKey, difficulty).then(
        (counter) => self.postMessage({ counter }),
        () => self.postMessage({ failed: true }),
    );
});
