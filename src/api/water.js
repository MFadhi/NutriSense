/** src/api/water.js */
import { get, post, del } from './client';
import { mockWater } from './mock/mockAdapter';

const isMock = import.meta.env.VITE_USE_MOCK === 'true';

export const addWater = (body) =>
  isMock ? mockWater.addWater(body) : post('/water', body);

export const getWater = async (date) => {
  if (isMock) return mockWater.getWater(date);
  const { entries } = await get(`/water?date=${date}`);
  return entries;
};

export const deleteWater = (id) =>
  isMock ? mockWater.deleteWater(id) : del(`/water/${id}`);

export const clearWaterForDate = async (date) => {
  if (isMock) {
    const entries = await mockWater.getWater(date);
    return Promise.all(entries.map(({ id }) => mockWater.deleteWater(id)));
  }
  return del(`/water?date=${date}`);
};
