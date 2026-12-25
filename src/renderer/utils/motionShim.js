// The motion drawing code (src/output/motion-*.js) is written for a page. In a worker these two names are all it lacks.
self.window = self;
self.document = { createElement: () => new OffscreenCanvas(300, 150), fonts: self.fonts };
