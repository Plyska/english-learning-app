import { useEffect, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { ArrowRight, AudioLines, Plus, Sparkles } from "lucide-react";
import {
  SongReader,
  readSavedAnalysis,
  readPendingAnalysis,
  clearPendingAnalysis,
  importBrowserSong,
  type SavedAnalysis,
  type PendingAnalysis,
} from "@/features/song-analysis";
import { songLibraryApi, type LibrarySong } from "@/features/song-library";
import { Button, Feedback } from "@/shared/ui/controls";
import {
  NewLibrarySong,
  SongLibraryDetails,
  songTitle,
} from "./SongLibraryPages";

export function SongsPage() {
  const [browserSong] = useState(readSavedAnalysis);
  const [pendingSong, setPendingSong] = useState(readPendingAnalysis);
  const [songs, setSongs] = useState<LibrarySong[]>([]);
  const [status, setStatus] = useState<"loading" | "ready" | "unavailable">(
    "loading",
  );
  const [transferring, setTransferring] = useState(false);
  const [message, setMessage] = useState("");
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    songLibraryApi
      .list("", controller.signal)
      .then((result) => {
        if (!controller.signal.aborted) {
          setSongs(result.songs);
          setStatus("ready");
        }
      })
      .catch(() => {
        if (!controller.signal.aborted) setStatus("unavailable");
      });
    return () => controller.abort();
  }, []);
  async function transferSong(song: SavedAnalysis | PendingAnalysis) {
    if (transferring) return;
    setTransferring(true);
    setMessage("");
    try {
      await importBrowserSong(song);
      if ("pending" in song) {
        clearPendingAnalysis(song.pending.requestId);
        setPendingSong(readPendingAnalysis());
      }
      setSongs((await songLibraryApi.list()).songs);
      setFailed(false);
      setMessage("Браузерний розбір збережено в базі та перевірено.");
    } catch (error) {
      setFailed(true);
      setMessage(
        error instanceof Error ? error.message : "Не вдалося перенести розбір.",
      );
    } finally {
      setTransferring(false);
    }
  }
  const any = songs.length > 0 || !!browserSong || !!pendingSong;
  return (
    <>
      <div className="page-heading">
        <div>
          <h1>Пісні</h1>
          <p className="muted mt-2">
            Зберігай тексти й повертайся до розборів.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Link className="btn secondary" to="/songs/quick-analysis">
            <Sparkles size={16} /> Швидкий розбір
          </Link>
          <Link className="btn" to="/songs/new">
            <Plus size={16} /> Нова пісня
          </Link>
        </div>
      </div>
      {status === "loading" && (
        <p role="status" className="muted mb-4">
          Завантажуємо пісні…
        </p>
      )}
      {status === "unavailable" && (
        <p role="alert" className="muted mb-4">
          База даних недоступна. Розбори в браузері можна переглядати на цьому
          пристрої.
        </p>
      )}
      {any ? (
        <div className="flex flex-col gap-4">
          {songs.map((song) => (
            <Link
              key={song.id}
              to={`/songs/${song.id}`}
              className="panel saved-song"
            >
              <AudioLines />
              <span>
                <small>{song.artist || "Без виконавця"}</small>
                <strong>{songTitle(song)}</strong>
                <small>
                  {!song.lyrics.trim()
                    ? "Текст ще не додано"
                    : song.analysis?.stale
                      ? "Попередній розбір застарів"
                      : song.analysis
                        ? "Є розбір"
                        : "Без розбору"}
                </small>
              </span>
              <ArrowRight size={18} />
            </Link>
          ))}
          {pendingSong && (
            <>
              <Link to="/songs/pending" className="panel saved-song">
                <AudioLines />
                <span>
                  <small>Очікує перенесення з браузера</small>
                  <strong>{pendingSong.lyrics.trim().split("\n")[0]}</strong>
                </span>
                <ArrowRight size={18} />
              </Link>
              {status === "ready" && (
                <Button
                  className="secondary"
                  onClick={() => void transferSong(pendingSong)}
                  disabled={transferring}
                >
                  {transferring ? "Переносимо…" : "Перенести розбір, що очікує"}
                </Button>
              )}
            </>
          )}
          {browserSong && (
            <>
              <Link to="/songs/local" className="panel saved-song">
                <AudioLines />
                <span>
                  <small>Розбір у цьому браузері</small>
                  <strong>{browserSong.lyrics.trim().split("\n")[0]}</strong>
                </span>
                <ArrowRight size={18} />
              </Link>
              {status === "ready" && (
                <Button
                  className="secondary"
                  onClick={() => void transferSong(browserSong)}
                  disabled={transferring}
                >
                  {transferring
                    ? "Переносимо…"
                    : "Перенести розбір із браузера в базу"}
                </Button>
              )}
            </>
          )}
          {message && <Feedback error={failed}>{message}</Feedback>}
        </div>
      ) : (
        status === "ready" && (
          <div className="empty panel">
            <AudioLines size={30} />
            <h2>Тут з’являться твої пісні</h2>
            <p>Додай текст пісні або посилання на трек Spotify.</p>
            <Link className="btn" to="/songs/new">
              <Plus size={16} /> Додати пісню
            </Link>
          </div>
        )
      )}
    </>
  );
}
export function SongDetails() {
  const { id } = useParams();
  const navigate = useNavigate();
  if (id === "new") return <NewLibrarySong />;
  if (
    id !== "current" &&
    id !== "quick-analysis" &&
    id !== "local" &&
    id !== "pending"
  )
    return <SongLibraryDetails />;
  return (
    <SongReader
      editing={id === "quick-analysis"}
      browserOnly={id === "local" || id === "pending"}
      pendingOnly={id === "pending"}
      openResult={(outcome) =>
        navigate(outcome === "pending" ? "/songs/pending" : "/songs/current", {
          replace: true,
        })
      }
      edit={() => navigate("/songs/quick-analysis")}
      leave={() => navigate("/songs")}
    />
  );
}
