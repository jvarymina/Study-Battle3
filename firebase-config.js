// ============================================================
//  هذا هو الملف الوحيد اللي هتعدّل فيه.
//  الصق مكان القيم اللي تحت إعدادات مشروعك من Firebase
//  (هنعملها سوا خطوة بخطوة)، وبعدها احفظ الملف.
// ============================================================

export const firebaseConfig = {
  // Import the functions you need from the SDKs you need
import { initializeApp } from "firebase/app";
// TODO: Add SDKs for Firebase products that you want to use
// https://firebase.google.com/docs/web/setup#available-libraries

// Your web app's Firebase configuration
const firebaseConfig = {
  apiKey: "AIzaSyBIhdQyXP9bBGHcyXM5gFdJUdwf8Up7U3o",
  authDomain: "studybattle2.firebaseapp.com",
  projectId: "studybattle2",
  storageBucket: "studybattle2.firebasestorage.app",
  messagingSenderId: "229273925153",
  appId: "1:229273925153:web:c1607cb52cb79a08695560"
};

// Initialize Firebase
const app = initializeApp(firebaseConfig);
