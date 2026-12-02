import { createStrangerRoom } from '../rooms/stranger-room.js';
import { createPrivateRoom } from '../rooms/private-room.js';
import { getUnoPreferences } from './preferences.js';

// UNO owns the seated room session; no 斗地主 entry or globals are involved.
export async function createUnoRoom() {
  const createRoom = getUnoPreferences().scene === 'private' ? createPrivateRoom : createStrangerRoom;
  const room = await createRoom({
    gameplay: true,
    mount: document.body,
    qualityInput: document.querySelector('#quality'),
    exposureInput: document.querySelector('#exposure'),
    viewButtons: [...document.querySelectorAll('[data-view]')],
  });
  window.__unoRoom = room;
  return room;
}
