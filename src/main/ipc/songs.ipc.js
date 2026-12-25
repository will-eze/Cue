import path from 'path';
import { app, ipcMain } from 'electron';
import { readLines } from '../import/read-lines.js';
import * as songs from '../db/songs.js';
import { parseSongFiles } from '../import/songs-import.js';
import { searchSongs, findSongs, fetchLyrics } from '../songs/song-scrape.js';

const h = (fn) => async (e, ...args) => {
  try { return await fn(e, ...args); } catch (err) { throw new Error(err.message); }
};

export function registerSongsIpc() {
  ipcMain.handle('songs:search', h((_e, query) => songs.search(query)));

  // Online songs — search every site at once, then split one candidate. All wrap errors into an { ok }
  // envelope so no network shows in the window instead of rejecting the IPC. Each result says whether the
  // library has it. A new search drops the one before it, and sends what is in so far as 'songScrape:part'.
  const known = (list) => songs.markExisting(list.map((s) => ({ ...s, words: s.text }))).map(({ words, ...s }) => s);
  let live = null;
  ipcMain.handle('songScrape:search', async (e, query, { again = false } = {}) => {
    live?.abort();
    const mine = live = new AbortController();
    try {
      const onPart = (list) => { if (!mine.signal.aborted && !e.sender.isDestroyed()) e.sender.send('songScrape:part', { query, results: known(list) }); };
      const { songs: found, missed } = await searchSongs(query, { signal: mine.signal, again, onPart });
      return { ok: true, results: known(found), missed };
    } catch (err) { return mine.signal.aborted ? { ok: false, stale: true } : { ok: false, error: err.message }; }
  });
  ipcMain.handle('songScrape:find', async (_e, title, { again = false } = {}) => {
    try { return { ok: true, ...(await findSongs(title, { again })) }; }
    catch (err) { return { ok: false, error: err.message }; }
  });
  ipcMain.handle('songScrape:fetch', async (_e, candidate) => {
    try { return { ok: true, ...(await fetchLyrics(candidate)) }; }
    catch (err) { return { ok: false, error: err.message }; }
  });
  ipcMain.handle('songs:matchTitles', h((_e, rawText) => songs.matchTitles(rawText)));
  ipcMain.handle('songs:readSetList', h((_e, rawText) => songs.readSetList(rawText)));
  ipcMain.handle('songs:scanSingerNotes', h(() => songs.scanSingerNotes()));
  ipcMain.handle('songs:applySingerNotes', h((_e, ids) => songs.applySingerNotes(ids)));
  ipcMain.handle('songs:rememberAliases', h((_e, pairs) => songs.rememberAliases(pairs)));
  ipcMain.handle('songs:listAliases', h((_e, songId) => songs.listAliases(songId)));
  ipcMain.handle('songs:forgetAlias', h((_e, songId, alias) => songs.forgetAlias(songId, alias)));
  ipcMain.handle('songs:readLines', h((_e, lines) => readLines(lines, path.join(app.isPackaged ? process.resourcesPath : path.join(app.getAppPath(), 'resources'), 'line-reader'))));
  ipcMain.handle('songs:importParse', h((_e, filePaths) => songs.markExisting(parseSongFiles(filePaths))));
  ipcMain.handle('songs:importGhs', h(() => songs.markExisting(songs.readBundledGhsRows())));
  ipcMain.handle('songs:importCommit', h((_e, parsedSongs) => songs.importSongs(parsedSongs)));
  ipcMain.handle('songs:listAll', h(() => songs.listAll()));
  ipcMain.handle('songs:get', h((_e, id) => songs.getById(id)));
  ipcMain.handle('songs:create', h((_e, data) => songs.create(data)));
  ipcMain.handle('songs:update', h((_e, id, data) => songs.update(id, data)));
  ipcMain.handle('songs:delete', h((_e, id) => songs.del(id)));
  ipcMain.handle('songs:addTag', h((_e, songId, tagId) => songs.addTag(songId, tagId)));
  ipcMain.handle('songs:removeTag', h((_e, songId, tagId) => songs.removeTag(songId, tagId)));
  ipcMain.handle('songs:setBackground', h((_e, songId, mediaId) => songs.setBackground(songId, mediaId)));
  ipcMain.handle('songs:setLock', h((_e, songId, locked) => songs.setLock(songId, locked)));
  ipcMain.handle('songs:deleteAll', h(() => songs.deleteAll()));
  ipcMain.handle('songs:applyStyleToSong', h((_e, songId, styleJson) => songs.applyStyleToSong(songId, styleJson)));

  // CCLI usage reporting — log fires when a song goes live (deduped in db layer);
  // report aggregates a date range for display/CSV export.
  ipcMain.handle('songs:logUsage', h((_e, songId) => songs.logUsage(songId)));
  ipcMain.handle('songs:usageReport', h((_e, fromIso, toIso) => songs.usageReport(fromIso, toIso)));
  ipcMain.handle('songs:usageClear', h(() => songs.usageClear()));

  ipcMain.handle('tags:list', h(() => songs.listTags()));
  ipcMain.handle('tags:create', h((_e, data) => songs.createTag(data)));
  ipcMain.handle('tags:update', h((_e, id, data) => songs.updateTag(id, data)));
  ipcMain.handle('tags:delete', h((_e, id) => songs.deleteTag(id)));
}
