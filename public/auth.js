// auth.js - Login Google native Capacitor + Firebase JS SDK; web tetap popup.
var authObj = firebase.auth();

function updateLoginUI(user){
  var txt = document.getElementById('statusText');
  var dot = document.getElementById('statusDot');
  var loginBtns = document.getElementById('loginBtns');
  var btnLogout = document.getElementById('btnLogout');
  var drawerName = document.getElementById('drawerName');
  var drawerEmail = document.getElementById('drawerEmail');
  if(user){
    if(txt) txt.textContent = user.displayName || user.email || 'Login';
    if(dot) dot.classList.add('on');
    if(loginBtns) loginBtns.style.display = 'none';
    if(btnLogout) btnLogout.classList.remove('hidden');
    if(drawerName) drawerName.textContent = user.displayName || 'Pengguna';
    if(drawerEmail) drawerEmail.textContent = user.email || '';
  } else {
    if(txt) txt.textContent = 'Belum login';
    if(dot) dot.classList.remove('on');
    if(loginBtns) loginBtns.style.display = 'flex';
    if(btnLogout) btnLogout.classList.add('hidden');
  }
}

authObj.onAuthStateChanged(function(user){ updateLoginUI(user); });

function isNative(){
  try { return !!(window.Capacitor && window.Capacitor.isNativePlatform && window.Capacitor.isNativePlatform()); }
  catch (_) { return false; }
}

async function loginGoogleNative(){
  var P=window.FahriNativePlugins || {};
  if(!P.FirebaseAuthentication) throw new Error('Plugin Firebase Authentication belum dimuat.');
  // Plugin melakukan alur Google Sign-In native; token kemudian dipakai untuk
  // membuat sesi Firebase JS agar Firestore aplikasi tetap mengenali pengguna.
  var result=await P.FirebaseAuthentication.signInWithGoogle();
  var idToken=result && result.credential && result.credential.idToken;
  var accessToken=result && result.credential && result.credential.accessToken;
  if(!idToken && !accessToken) throw new Error('Google Sign-In tidak mengembalikan token Firebase.');
  var credential=firebase.auth.GoogleAuthProvider.credential(idToken || null, accessToken || null);
  var signed=await authObj.signInWithCredential(credential);
  updateLoginUI(signed.user);
  return signed;
}

function pasang(id, provName){
  var b = document.getElementById(id);
  if(!b) return;
  b.onclick = async function(e){
    e.preventDefault();
    if (window.__authBusy) return;
    window.__authBusy = true;
    try {
      if(provName === 'google' && isNative()) {
        await loginGoogleNative();
      } else {
        var p = provName === 'google' ? new firebase.auth.GoogleAuthProvider() : new firebase.auth.GithubAuthProvider();
        if(isNative()) {
          // Github native tidak diubah pada patch ini; jalur web tetap popup.
          await authObj.signInWithRedirect(p);
        } else {
          var result=await authObj.signInWithPopup(p);
          updateLoginUI(result.user);
        }
      }
    } catch(err) {
      var kode=(err && (err.code || err.message)) || '';
      if(/cancel|cancelled|popup-closed-by-user|SIGN_IN_CANCELED/i.test(String(kode))) return;
      console.error('LOGIN gagal:',err);
      alert('Login belum berhasil. Silakan coba kembali.'+(kode?' ['+String(kode).slice(0,160)+']':''));
    } finally { window.__authBusy=false; }
  };
}

function pasangSemua(){
  pasang('btnGoogle','google'); pasang('btnGithub','github');
  pasang('btn-google','google'); pasang('btn-github','github');
  pasang('login-google','google'); pasang('login-github','github');
  var lo=document.getElementById('btnLogout');
  if(lo){ lo.onclick=async function(){
    try { if(isNative() && window.FahriNativePlugins && window.FahriNativePlugins.FirebaseAuthentication) await window.FahriNativePlugins.FirebaseAuthentication.signOut(); }
    catch(e){ console.warn('Native signOut:',e); }
    await authObj.signOut();
  }; }
}

if(document.readyState==='loading') document.addEventListener('DOMContentLoaded',pasangSemua);
else pasangSemua();

if(isNative()){
  try{
    var sb=window.Capacitor.Plugins && window.Capacitor.Plugins.StatusBar;
    if(sb){ sb.hide().catch(function(){}); sb.setOverlaysWebView({overlay:true}).catch(function(){}); }
  }catch(_){}
}
