export function createD1Store(binding) {
  if (!binding || typeof binding.prepare !== "function" || typeof binding.batch !== "function") {
    throw new Error("d1-binding-required");
  }

  return {
    async first(sql, params = []) {
      return binding.prepare(sql).bind(...params).first();
    },

    async all(sql, params = []) {
      const result = await binding.prepare(sql).bind(...params).all();
      return Array.isArray(result.results) ? result.results : [];
    },

    async run(sql, params = []) {
      return binding.prepare(sql).bind(...params).run();
    },

    async batch(operations) {
      if (!Array.isArray(operations) || operations.length === 0) return [];
      const statements = operations.map(({ sql, params = [] }) => binding.prepare(sql).bind(...params));
      return binding.batch(statements);
    },
  };
}
