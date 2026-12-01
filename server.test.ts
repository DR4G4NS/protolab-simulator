import {test,expect} from 'bun:test';
import {containedFile,handleRequest} from './server';
test('asset resolver requires a contained path', () => {
  expect(containedFile('/assets/main.js')).toBeTruthy();
  expect(containedFile('/../outside')).toBeNull();
  expect(containedFile('/a\\..\\outside')).toBeNull();
});
test('missing modules return 404 and health identifies the application',async () => {
  const request = (path:string) => handleRequest(new Request('http://localhost'+path,{headers:{accept:'text/html'}}));
  expect((await request('/missing.js')).status).toBe(404);
  expect((await request('/%zz')).status).toBe(400);
  const health = await request('/__protolab_health');
  expect(health.status).toBe(200);
  expect(await health.json()).toMatchObject({app:'protolab',mode:'dist'});
});

test('gzip negotiation varies both representations and honors explicit q=0', async () => {
  for (const [header, expected] of [['gzip;q=0, *;q=1', null], ['GZip;q=0.8', 'gzip']] as const) {
    const res = await handleRequest(new Request('http://localhost/', {headers:{'Accept-Encoding':header}}));
    expect(res.status).toBe(200);
    expect(res.headers.get('Vary')).toBe('Accept-Encoding');
    expect(res.headers.get('Content-Encoding')).toBe(expected);
  }
});
