import { initializeApp } from "firebase/app";
import { 
  getFirestore, collection, addDoc, query, orderBy, limit, getDocs 
} from "firebase/firestore";
import { LeaderboardEntry } from "../types";

let dbPromise: Promise<any> | null = null;

async function loadFirebase() {
  if (dbPromise) return dbPromise;

  dbPromise = (async () => {
    const res = await fetch("/firebase.json");
    const conf = await res.json();
    const app = initializeApp(conf);
    return getFirestore(app);
  })();

  return dbPromise;
}

export async function saveScore(entry: Omit<LeaderboardEntry, "timestamp">) {
  const db = await loadFirebase();
  const finalEntry: LeaderboardEntry = {
    ...entry,
    timestamp: Date.now(),
  };
  await addDoc(collection(db, "leaderboard"), finalEntry);
}

export async function getTopScores(limitCount: number = 20): Promise<LeaderboardEntry[]> {
  const db = await loadFirebase();
  const q = query(
    collection(db, "leaderboard"),
    orderBy("score", "desc"),
    limit(limitCount)
  );

  const snap = await getDocs(q);

  const result: LeaderboardEntry[] = snap.docs.map(doc => {
    const data = doc.data();
    return {
      name: data.name ?? "Unknown",
      score: data.score ?? 0,
      character: data.character ?? "sparky",
      timestamp: data.timestamp ?? 0,
    };
  });

  return result;
}

// compatibility
export const saveScoreToFirestore = saveScore;
export const getLeaderboardFromFirestore = getTopScores;
export const checkOnlineStatus = () => navigator.onLine;
