import { useEffect, useState, type FormEvent } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import {
  ArrowLeft,
  ArrowRight,
  ExternalLink,
  Pencil,
  Sparkles,
} from "lucide-react";
import {
  songLibraryApi,
  libraryError,
  type LibrarySong,
  type LibrarySongInput,
} from "@/features/song-library";
import { SongReader } from "@/features/song-analysis";
import { Badge, Button, Feedback, Input, Textarea } from "@/shared/ui/controls";

export function songTitle(song: LibrarySong) {
  return (
    song.title ||
    song.lyrics
      .trim()
      .split("\n")
      .find((line) => line.trim())
      ?.trim() ||
    "Пісня без назви"
  );
}
function useLibrarySong(id: string) {
  const [song, setSong] = useState<LibrarySong>();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  useEffect(() => {
    const controller = new AbortController();
    songLibraryApi
      .get(id, controller.signal)
      .then((result) => {
        if (!controller.signal.aborted) setSong(result.song);
      })
      .catch((err) => {
        if (!controller.signal.aborted) setError(libraryError(err));
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [id]);
  return { song, loading, error };
}
function MissingSong({ error }: { error: string }) {
  return (
    <div className="empty panel">
      <h1>Не вдалося відкрити пісню</h1>
      {error && <Feedback error>{error}</Feedback>}
      <Link className="btn" to="/songs">
        До пісень
      </Link>
    </div>
  );
}
export function SongLibraryDetails() {
  const { id = "" } = useParams();
  const { song, loading, error } = useLibrarySong(id);
  if (loading) return <p role="status">Завантажуємо пісню…</p>;
  if (!song) return <MissingSong error={error} />;
  return (
    <>
      <Link className="back" to="/songs">
        <ArrowLeft size={16} /> До пісень
      </Link>
      <div className="page-heading">
        <div>
          <h1>{songTitle(song)}</h1>
          {song.artist && <p className="muted mt-2">{song.artist}</p>}
        </div>
        <div className="flex flex-wrap gap-2">
          <Link className="btn secondary" to={`/songs/${song.id}/edit`}>
            <Pencil size={15} /> Редагувати
          </Link>
          {song.lyrics.trim() && (
            <Link className="btn" to={`/songs/${song.id}/analyze`}>
              <Sparkles size={15} /> Проаналізувати
            </Link>
          )}
        </div>
      </div>
      {song.spotifyUrl && (
        <a
          className="back"
          href={song.spotifyUrl}
          target="_blank"
          rel="noopener noreferrer"
        >
          Відкрити трек у Spotify <ExternalLink size={15} />
        </a>
      )}
      {song.analysis && (
        <section className="panel mb-4">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div>
              <Badge>
                {song.analysis.stale ? "Текст змінено" : "Є розбір"}
              </Badge>
              <p className="mt-2">
                {song.analysis.stale
                  ? "Попередній розбір стосується іншої версії тексту."
                  : "Розбір збережено для поточного тексту."}
              </p>
            </div>
            <Link className="btn secondary" to={`/songs/${song.id}/analysis`}>
              {!song.analysis.available
                ? "Переглянути інші розбори"
                : song.analysis.stale
                  ? "Переглянути попередній розбір"
                  : "Відкрити розбір"}{" "}
              <ArrowRight size={15} />
            </Link>
          </div>
          {song.analysis.stale && !song.analysis.available && (
            <p className="mt-2 text-sm">
              Початковий текст цього розбору недоступний; сам результат
              збережено в базі.
            </p>
          )}
        </section>
      )}
      <section className="panel">
        <h2>Текст пісні</h2>
        {song.lyrics.trim() ? (
          <p className="mt-5 whitespace-pre-wrap break-words !text-foreground">
            {song.lyrics}
          </p>
        ) : (
          <div className="mt-4">
            <p>Текст ще не додано. Для аналізу встав його вручну.</p>
            <Link className="back mt-3 !mb-0" to={`/songs/${song.id}/edit`}>
              Додати текст <ArrowRight size={15} />
            </Link>
          </div>
        )}
      </section>
    </>
  );
}
function SongForm({ song }: { song?: LibrarySong }) {
  const navigate = useNavigate();
  const [id] = useState(() => crypto.randomUUID());
  const [title, setTitle] = useState(song?.title ?? "");
  const [artist, setArtist] = useState(song?.artist ?? "");
  const [spotifyUrl, setSpotifyUrl] = useState(song?.spotifyUrl ?? "");
  const [lyrics, setLyrics] = useState(song?.lyrics ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!lyrics.trim() && !spotifyUrl.trim()) {
      setError("Додай текст пісні або посилання на трек Spotify.");
      return;
    }
    setBusy(true);
    setError("");
    const input: LibrarySongInput = {
      title: title.trim(),
      artist: artist.trim(),
      spotifyUrl: spotifyUrl.trim() || null,
      lyrics,
    };
    try {
      const result = song
        ? await songLibraryApi.update(song, input)
        : await songLibraryApi.create(id, input);
      navigate(`/songs/${result.song.id}`, { replace: true });
    } catch (err) {
      setError(libraryError(err));
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <Link className="back" to={song ? `/songs/${song.id}` : "/songs"}>
        <ArrowLeft size={16} /> {song ? "До пісні" : "До пісень"}
      </Link>
      <div className="page-heading">
        <h1>{song ? "Редагувати пісню" : "Нова пісня"}</h1>
      </div>
      <section className="panel max-w-[860px]">
        <form className="grid gap-5" onSubmit={(event) => void submit(event)}>
          <div className="grid gap-4 sm:grid-cols-2">
            <label className="grid gap-2">
              Назва
              <Input
                maxLength={200}
                value={title}
                onChange={(event) => setTitle(event.target.value)}
                placeholder="Назва пісні"
              />
            </label>
            <label className="grid gap-2">
              Виконавець
              <Input
                maxLength={200}
                value={artist}
                onChange={(event) => setArtist(event.target.value)}
                placeholder="Ім’я виконавця"
              />
            </label>
          </div>
          <label className="grid gap-2">
            Посилання Spotify{" "}
            <span className="text-sm text-muted-foreground">Необов’язково</span>
            <Input
              type="url"
              maxLength={2048}
              value={spotifyUrl}
              onChange={(event) => setSpotifyUrl(event.target.value)}
              placeholder="https://open.spotify.com/track/…"
            />
          </label>
          <label className="grid gap-2">
            Текст пісні{" "}
            <span className="text-sm text-muted-foreground">
              Необов’язково, якщо є посилання. Для аналізу текст потрібно
              вставити вручну.
            </span>
            <Textarea
              value={lyrics}
              onChange={(event) => setLyrics(event.target.value)}
              maxLength={20000}
              rows={12}
              className="resize-y"
              placeholder="Встав текст пісні…"
            />
          </label>
          {song?.analysis && lyrics !== song.lyrics && (
            <p className="text-sm text-muted-foreground">
              Після зміни тексту попередній розбір буде позначено як застарілий
              і збережено з його початковим текстом.
            </p>
          )}
          {error && <Feedback error>{error}</Feedback>}
          <div className="flex flex-wrap gap-3">
            <Button type="submit" disabled={busy}>
              {busy ? "Зберігаємо…" : "Зберегти пісню"}
            </Button>
            <Link
              className="btn secondary"
              to={song ? `/songs/${song.id}` : "/songs"}
            >
              Скасувати
            </Link>
          </div>
        </form>
      </section>
    </>
  );
}
export function NewLibrarySong() {
  return <SongForm />;
}
export function EditLibrarySong() {
  const { songId = "" } = useParams();
  const { song, loading, error } = useLibrarySong(songId);
  if (loading) return <p role="status">Завантажуємо пісню…</p>;
  return song ? (
    <SongForm key={song.id} song={song} />
  ) : (
    <MissingSong error={error} />
  );
}
export function LibraryAnalysisPage({ editing }: { editing: boolean }) {
  const { songId = "" } = useParams();
  const navigate = useNavigate();
  const { song, loading, error } = useLibrarySong(songId);
  if (loading) return <p role="status">Завантажуємо пісню…</p>;
  if (!song) return <MissingSong error={error} />;
  if (editing && !song.lyrics.trim())
    return (
      <div className="empty panel">
        <h1>Спочатку додай текст</h1>
        <p>Для аналізу потрібен вставлений текст пісні.</p>
        <Link className="btn" to={`/songs/${song.id}/edit`}>
          Додати текст
        </Link>
      </div>
    );
  return (
    <SongReader
      key={song.id}
      editing={editing}
      browserOnly={false}
      pendingOnly={false}
      librarySong={song}
      reanalyze={() => navigate(`/songs/${song.id}/analyze`)}
      openResult={(outcome) =>
        navigate(
          outcome === "pending"
            ? "/songs/pending"
            : `/songs/${song.id}/analysis`,
          { replace: true },
        )
      }
      edit={() => navigate(`/songs/${song.id}/edit`)}
      leave={() => navigate(`/songs/${song.id}`)}
    />
  );
}
