# ذا كابو · النسخة الحقيقية (المرحلة 1)

دخول، واسم، وسرقة، وقهوة، ومطعم، وحجز، وترتيب. كل النتايج بيحسبها Supabase.

## تشغيلها على جهازك
من فولدر المشروع:

```powershell
node .claude/serve.js app 3000
```

وافتح http://localhost:3000

## الدخول بلينك الإيميل
شغال من غير إعدادات، **بس** خدمة الإيميل الافتراضية في Supabase بتبعت لإيميلات أعضاء المؤسسة بس، وبعدد قليل في الساعة. تنفع تجرب بيها انت، مش لأصحابك.

## الدخول بجوجل (لأصحابك)
1. من Google Cloud Console اعمل مشروع، وبعدين إعداد شاشة الموافقة (External).
2. اعمل OAuth client ID نوعه Web application:
   - Authorized JavaScript origins: `http://localhost:3000`
   - Authorized redirect URI: `https://baccvpcnwusqieqvrzsk.supabase.co/auth/v1/callback`
3. من Supabase: Authentication ← Providers ← Google، فعّله والصق الـ Client ID والـ Client Secret. **متبعتهمش في الشات ومتحطهمش في الكود.**
4. من Authentication ← URL Configuration: خلّي Site URL `http://localhost:3000` وضيف `http://localhost:3000/**` في Redirect URLs.
5. طول ما شاشة الموافقة في وضع Testing، لازم تضيف إيميلات أصحابك كـ Test users.

## لما نرفعها على استضافة
ارفع فولدر `app/` زي ما هو (من غير build)، وضيف لينك الاستضافة في نفس الأماكن اللي فيها `localhost:3000`.

## تجربة الشاشات من غير سيرفر
`main.js` بيقبل `window.CAPO_API` مكان السيرفر الحقيقي.
