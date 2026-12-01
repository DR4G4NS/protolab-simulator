import page from './index.html';
import { workerSources } from './build';

const server = Bun.serve({
  port: Number(Bun.env.PORT || 3000),
  development: true,
  routes: {
    '/': page,
    ...Object.fromEntries(Object.entries(workerSources).map(([route, source]) => [
      route,
      async () => {
        const bundle = await Bun.build({ entrypoints: [source], target: 'browser', sourcemap: 'inline' });
        if (!bundle.success) {
          for (const error of bundle.logs) console.error(error);
          return new Response('Error al compilar el worker', { status: 500 });
        }
        return new Response(bundle.outputs[0], {
          headers: { 'Content-Type': 'text/javascript', 'Cache-Control': 'no-store' },
        });
      },
    ])),
  },
});
console.log(`ProtoLab · desarrollo en ${server.url}`);
