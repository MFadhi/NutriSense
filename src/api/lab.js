import { get, post, patch, del, request } from './client';
import { mockLab } from './mock/mockAdapter';

const isMock = import.meta.env.VITE_USE_MOCK === 'true';

export const getConsent = () =>
  isMock ? mockLab.getConsent() : get('/lab/consent');

export const setConsent = (consented = true) =>
  isMock ? mockLab.setConsent(consented) : post('/lab/consent', { consented });

export const withdrawConsent = () =>
  isMock ? mockLab.withdrawConsent() : del('/lab/consent');

export const uploadReport = (formData) => {
  if (isMock) return mockLab.uploadReport(formData);
  return request('/lab/reports/upload', {
    method: 'POST',
    body: formData,
    timeoutMs: 30000,
  });
};

export const listReports = () =>
  isMock ? mockLab.listReports() : get('/lab/reports');

export const getReport = (id) =>
  isMock ? mockLab.getReport(id) : get(`/lab/reports/${id}`);

export const deleteReport = (id) =>
  isMock ? mockLab.deleteReport(id) : del(`/lab/reports/${id}`);

export const saveResults = (results) =>
  isMock ? mockLab.saveResults(results) : post('/lab/results', { results });

export const listResults = (params = {}) => {
  if (isMock) return mockLab.listResults(params);
  const q = new URLSearchParams(params).toString();
  return get(`/lab/results${q ? `?${q}` : ''}`);
};

export const getResultsHistory = () =>
  isMock ? mockLab.getResultsHistory() : get('/lab/results/history');

export const updateResult = (id, patchBody) =>
  isMock ? mockLab.updateResult(id, patchBody) : patch(`/lab/results/${id}`, patchBody);

export const deleteResult = (id) =>
  isMock ? mockLab.deleteResult(id) : del(`/lab/results/${id}`);

export const getInsights = () =>
  isMock ? mockLab.getInsights() : get('/lab/insights');

export const evaluateAdHoc = (parameter, value, unit) =>
  isMock ? mockLab.evaluateAdHoc(parameter, value, unit) : post('/lab/insights/evaluate', { parameter, value, unit });
