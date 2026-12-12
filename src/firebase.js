import { initializeApp } from 'firebase/app'
import { Capacitor } from '@capacitor/core'
import { FirebaseAuthentication } from '@capacitor-firebase/authentication'
import {
  getAuth,
  GoogleAuthProvider,
  signInWithPopup,
  signInWithCredential,
  signOut,
  onAuthStateChanged,
} from 'firebase/auth'
import {
  getFirestore,
  collection,
  onSnapshot,
  doc,
  setDoc,
  deleteDoc,
  addDoc,
  getDocs,
  serverTimestamp,
  enableIndexedDbPersistence,
} from 'firebase/firestore'

// La config web de Firebase llega por variables de entorno (VITE_FIREBASE_*):
// en local desde .env.local (ver .env.example) y en GitHub Actions desde los
// Secrets del repo. No es un secreto: la seguridad está en las reglas de
// Firestore y en los dominios autorizados de Authentication.
const firebaseConfig = {
  apiKey: import.meta.env.VITE_FIREBASE_API_KEY,
  authDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN,
  projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID,
  storageBucket: import.meta.env.VITE_FIREBASE_STORAGE_BUCKET,
  messagingSenderId: import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID,
  appId: import.meta.env.VITE_FIREBASE_APP_ID,
}

const missing = Object.entries(firebaseConfig)
  .filter(([, value]) => !value)
  .map(([key]) => key)
if (missing.length) {
  throw new Error(
    `Falta la config de Firebase (${missing.join(', ')}). ` +
      'En local crea .env.local a partir de .env.example; en GitHub revisa los Secrets VITE_FIREBASE_*.'
  )
}

export const app = initializeApp(firebaseConfig)
export const auth = getAuth(app)
export const db = getFirestore(app)

try {
  enableIndexedDbPersistence(db)
} catch (e) {
  console.warn('Persistencia offline no disponible:', e)
}

export const googleProvider = new GoogleAuthProvider()

// Las facturas del correo ya no se leen desde la app: las lee una vez al día el
// script de Gmail del presupuesto familiar y las deja en el hogar. Por eso el
// login ya no pide permiso para leer Gmail.


// En la app nativa (Android empaquetado con Capacitor) el popup de Google no
// funciona: Google bloquea el login OAuth dentro de un WebView embebido
// ("disallowed_useragent"). Ahí usamos el selector nativo de cuentas de
// Google y con el idToken que devuelve iniciamos sesión en el SDK de
// Firebase (misma sesión/reglas que la versión web).
//
// En web volvimos a signInWithPopup (el login por redirect falló peor: el
// handler de Firebase entre github.io y firebaseapp.com necesita guardar
// estado entre dominios y varios navegadores modernos ya lo bloquean por
// defecto — daba "The requested action is invalid"). El aviso de
// "Cross-Origin-Opener-Policy... window.close" que se ve en consola con
// popup es cosmético (Firebase ya lo maneja internamente); no debería
// impedir el login.
export async function loginWithGoogle() {
  if (Capacitor.isNativePlatform()) {
    const result = await FirebaseAuthentication.signInWithGoogle()
    const idToken = result?.credential?.idToken
    if (!idToken) throw new Error('No se recibió el token de Google.')
    const credential = GoogleAuthProvider.credential(idToken)
    return signInWithCredential(auth, credential)
  }
  return signInWithPopup(auth, googleProvider)
}

export async function logout() {
  try {
    localStorage.removeItem('kyuby_gmail_token') // permiso de Gmail de antes
  } catch {
    // noop
  }
  if (Capacitor.isNativePlatform()) {
    try {
      await FirebaseAuthentication.signOut()
    } catch (e) {
      console.warn('Error cerrando sesión nativa:', e)
    }
  }
  return signOut(auth)
}

export function watchAuth(cb) {
  return onAuthStateChanged(auth, cb)
}

export {
  collection,
  onSnapshot,
  doc,
  setDoc,
  deleteDoc,
  addDoc,
  getDocs,
  serverTimestamp,
}
