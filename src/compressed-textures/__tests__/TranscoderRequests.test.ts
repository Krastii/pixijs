import { loadBasisOnWorker } from '../basis/worker/loadBasisOnWorker';
import { loadKTX2onWorker } from '../ktx2/worker/loadKTX2onWorker';

type Transcoder = 'ktx2' | 'basis';

describe('Transcoder requests', () =>
{
    const OriginalPromise = globalThis.Promise;
    const loaders = { ktx2: loadKTX2onWorker, basis: loadBasisOnWorker };
    // Each loader creates its worker on the first load and keeps it, so these are shared by the tests.
    const workers: Partial<Record<Transcoder, Worker>> = {};

    /**
     * Starts a load on a fake worker and spies on the resolvers the loader stores for it.
     * @param transcoder - The transcoder to load with.
     * @param url - The url to load.
     */
    function startLoad(transcoder: Transcoder, url: string)
    {
        let resolve: jest.Mock;
        let reject: jest.Mock;

        jest.spyOn(globalThis, 'Worker').mockImplementation(() =>
        {
            workers[transcoder] = { postMessage: jest.fn() } as unknown as Worker;

            return workers[transcoder];
        });
        jest.spyOn(globalThis, 'Promise').mockImplementation((executor) =>
            new OriginalPromise((res, rej) =>
            {
                resolve = jest.fn(res);
                reject = jest.fn(rej);
                executor(resolve, reject);
            }));

        const promise = loaders[transcoder](url, []);

        jest.restoreAllMocks();

        return { promise, resolve, reject };
    }

    function respond(transcoder: Transcoder, data: Record<string, unknown>)
    {
        workers[transcoder].onmessage({ data } as MessageEvent);
    }

    afterEach(() => jest.restoreAllMocks());

    // Whether a stored resolver keeps the transcoded levels alive depends on the JavaScript engine, so these
    // check that a settled request is dropped instead of measuring memory.
    it.each<Transcoder>(['ktx2', 'basis'])('should drop a %s request once it is resolved', async (transcoder) =>
    {
        const url = `resolved.${transcoder}`;
        const textureOptions = { width: 8, height: 8 };
        const { promise, resolve, reject } = startLoad(transcoder, url);

        respond(transcoder, { success: true, url, textureOptions });
        respond(transcoder, { success: true, url, textureOptions });
        respond(transcoder, { type: 'error', err: new Error('Late error.'), url });

        await expect(promise).resolves.toBe(textureOptions);
        expect(resolve).toHaveBeenCalledTimes(1);
        expect(reject).not.toHaveBeenCalled();
    });

    it('should drop a ktx2 request once it is rejected', async () =>
    {
        const url = 'rejected.ktx2';
        const err = new Error('Unable to transcode basis texture.');
        const { promise, resolve, reject } = startLoad('ktx2', url);

        respond('ktx2', { type: 'error', err, url });
        respond('ktx2', { type: 'error', err, url });
        respond('ktx2', { success: true, url, textureOptions: {} });

        await expect(promise).rejects.toBe(err);
        expect(reject).toHaveBeenCalledTimes(1);
        expect(resolve).not.toHaveBeenCalled();
    });

    it.each<Transcoder>(['ktx2', 'basis'])('should load a %s url again after it settled', async (transcoder) =>
    {
        const url = `again.${transcoder}`;
        const first = { width: 8 };
        const second = { width: 16 };
        const firstLoad = startLoad(transcoder, url);

        respond(transcoder, { success: true, url, textureOptions: first });

        const secondLoad = startLoad(transcoder, url);

        respond(transcoder, { success: true, url, textureOptions: second });

        await expect(firstLoad.promise).resolves.toBe(first);
        await expect(secondLoad.promise).resolves.toBe(second);
    });
});
