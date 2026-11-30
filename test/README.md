# Sample QR images

QR codes for trying QRystal: scan them from the screen with the app's camera, upload them in the app's gallery mode, or upload them on the website.

**Spam links are made up.** The scam domains don't point to real sites, and the IP addresses are from the documentation-only ranges `192.0.2.x` and `198.51.100.x` (RFC 5737), which never reach a real server. QRystal never opens a scanned link by itself anyway.

Scores are from the v2 character-level model, read from the website, which gives the same results as the app. "Known site" means the link is on the built-in safe list, so the model isn't used.

## Real (expected: Safe)

| Image | Link | QRystal v2 |
|---|---|---|
| Github.jpg | (stylised code) | — |
| Prooftag.jpg | https://prooftag.net/ | Safe (48.9%, close to the 50% line) |
| Stackoverflow.jpg | (stylised code) | — |
| Google.jpg | https://www.google.com/ | Safe (known site) |
| Wikipedia.jpg | https://www.wikipedia.org/ | Safe (known site) |
| YouTube.jpg | https://www.youtube.com/ | Safe (known site) |
| Amazon.jpg | https://www.amazon.in/ | Safe (known site) |
| IRCTC.jpg | https://www.irctc.co.in/ | Safe (known site) |
| IndiaGov.jpg | https://www.india.gov.in/ | Safe (known site) |
| TensorFlow.jpg | https://www.tensorflow.org/ | Safe (0.6%) |
| PyTorch.jpg | https://pytorch.org/ | Safe (23.9%) |
| NYTimes.jpg | https://www.nytimes.com/section/technology | Safe (19.9%) |
| ESPNcricinfo.jpg | https://www.espncricinfo.com/ | Safe (18.8%) |

Github.jpg and Stackoverflow.jpg use a decorative dot style that some decoders (e.g. OpenCV) can't read.

## Spam (expected: Not safe)

| Image | Link | QRystal v2 |
|---|---|---|
| Spam1.jpg | http://bw-winelist-website-prod.s3-website-us-west-2.amazonaws.com/winelist-demo/ | Not safe (66.3%) |
| Spam2.jpg | https://sca-atl.com/scam-of-the-week-fake-qr-codes/ | Safe (32.4%). This is actually a news article *about* QR scams, not a scam link. |
| Spam3.jpg | http://qrs.ly/wv1ej8b | Not safe (91.7%) |
| Spam4.jpg | http://secure-sbi-kyc-update.xyz/verify | Not safe (99.9%) |
| Spam5.jpg | http://paypal-account-verify.login-secure.tk/update | Not safe (82.4%) |
| Spam6.jpg | http://free-recharge-offer.ml/claim?mobile= | Not safe (94.3%) |
| Spam7.jpg | http://amaz0n-prize-winner.top/claim | Not safe (86.0%) |
| Spam8.jpg | http://198.51.100.23:8080/bins/mozi.m | Not safe (100.0%) |
| Spam9.jpg | http://kbc-lottery-winner.ga/whatsapp/claim | Not safe (99.7%) |
| Spam10.jpg | http://user@verify-account.ru//redirect/login | Not safe (98.1%) |
| Spam11.jpg | http://electricity-bill-update.gq/pay-now | Not safe (94.2%) |
| Spam12.jpg | http://upi-refund-support.xyz/collect?amount=4999 | Not safe (94.7%) |
| Spam13.jpg | http://instagram-copyright-appeal.online/form | Not safe (94.8%) |
