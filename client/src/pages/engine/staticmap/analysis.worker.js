import { analyze } from './analysis.core';

onmessage = (e) => {
  const { id, job } = e.data;
  try { postMessage({ id, out: analyze(job) }); } catch (err) { postMessage({ id, error: String((err && err.message) || err) }); }
};
