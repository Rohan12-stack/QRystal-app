"""Regenerate test/fixtures/encode_vectors.json from the Python encode().
Run from the repo root:  python mobile_app/test/fixtures/gen_encode_vectors.py"""
import json, sys
sys.path.insert(0, 'backend/training')
from train_char import encode, preprocess
urls = [
 'https://www.Google.com/', '  HTTP://Site.COM ', 'HTTPS://EXAMPLE.ORG///', 'http://http://double.com',
 'https://https://x.com', 'ftp://files.example.com/a', 'www.example.com', 'example.com/path/',
 'http://user@evil.com/login', 'http://google.com@evil.ru/x', 'http://192.168.4.20/login.php',
 'http://45.33.12.9:8080/bins/mozi.m', 'https://xn--pple-43d.com', 'https://аpple.com/login',
 'https://example.com/café', 'https://emoji.example/\U0001F600\U0001F680/x', 'http://İstanbul.com',
 'http://Kelvin.com', '', '   ', '/', '///', 'http://', 'https://', '\t\nhttps://tabs.com\r\n',
 ' https://nbsp.com　', '﻿https://bom.com', '\x1chttps://fs.com\x1f',
 'https://a.com/' + 'x' * 250, 'https://b.com/' + '\U0001F600' * 210, 'https://c.com/search?q=hello world&x=1',
 'https://secure-sbi-kyc-update.xyz/verify', 'upi://pay?pa=x@upi&am=10', 'HtTpS://MiXeD.CaSe/PaTh?Q=A#Frag',
 'https://example.com/~user/%20file', 'https://example.com/\back\slash', 'mailto:someone@example.com',
 'http://paypal-secure-login.verify-account.tk/update/', 'https://www.irctc.co.in/nget/train-search',
]
out = [{'url': u, 'preprocessed': preprocess(u), 'ids': encode(u).tolist()} for u in urls]
json.dump(out, open('mobile_app/test/fixtures/encode_vectors.json', 'w', encoding='utf-8'), ensure_ascii=True, indent=0)
print(len(out), 'vectors')
