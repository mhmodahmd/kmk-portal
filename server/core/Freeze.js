/**
 * تجميد هذه النسخة عند نقل البوابة إلى خادم آخر (docs/12، المرحلة 5).
 * بعد التجميد لا يُكتب شيء هنا ولا يُرسل بريد: كل طلب يُرد برسالة «أعد تحميل الصفحة»،
 * فتأخذ الواجهات القديمة المحفوظة في الأجهزة العنوان الجديد، ولا يُسجَّل حضور أو عهدة في النسخة القديمة.
 * يبقى للمدير: الدخول، وتصدير النسخة (Export).
 */
/** يشغّلها مالك المشروع من المحرر: تجمّد البوابة وتفتح التصدير 3 ساعات */
function freezePortal() {
  PropertiesService.getScriptProperties().setProperty('PORTAL_FROZEN', nowIso());
  Logger.log('The portal is frozen. Run unfreezePortal to open it again.');
  openExport();
}
/** يعيد البوابة للعمل هنا (عند التراجع عن النقل) ويغلق التصدير */
function unfreezePortal() {
  PropertiesService.getScriptProperties().deleteProperty('PORTAL_FROZEN');
  Logger.log('The portal is open again.');
  closeExport();
}

var Freeze = {
  on_: function () { return !!PropertiesService.getScriptProperties().getProperty('PORTAL_FROZEN'); },

  assert_: function (req) {
    if (!Freeze.on_()) return;
    var a = req.action;
    if (a === 'system.status' || a === 'auth.logout' || a.indexOf('system.export.') === 0) return;
    if (a === 'auth.login') {
      var name = String((req.payload && req.payload.username) || '').trim().toLowerCase();
      if (Db.view('core', 'Users').some(function (u) { return u.username === name && u.active && u.isSuperAdmin; })) return;
    }
    throw appError('البوابة تنتقل إلى خادم أسرع. أعد تحميل الصفحة، وإن لم تفتح فحاول بعد دقائق.', 'UPDATE_REQUIRED');
  }
};
