import 'dart:convert';

import 'package:flutter_test/flutter_test.dart';
import 'package:insightflow/src/clean.dart';

enum _Cup { small }

void main() {
  group('links', () {
    test('keep nothing that may be a sign-in token', () {
      expect(
        cleanUrl('https://shop.example/invite/9f8b7c6d5e4f3a2b1c0d9e8f?token=abc&utm_source=mail&utm_medium=may#id=x'),
        'https://shop.example/invite/[redacted]?utm_source=mail&utm_medium=may',
      );
      expect(cleanUrl('shop://ana:secret@host/cart'), 'shop://host/cart');
      expect(cleanUrl('shop://reset?code=123456'), 'shop://reset');
      expect(cleanUrl('/cart?coupon=SECRET'), '/cart');
      expect(cleanUrl('https://shop.example/aaaaaaaaaaaaaaaaaaa%31'), 'https://shop.example/[redacted]');
    });

    test('keep the words in their path', () {
      const article = 'https://shop.example/how-we-roast-our-coffee-beans/2024/100%';
      expect(cleanUrl(article), article);
    });

    test('give their campaign away', () {
      expect(campaignOf('https://shop.example/?a=1&utm_source=mail&utm_term=tea#utm_medium=x'),
          'utm_source=mail&utm_term=tea');
      expect(campaignOf('shop://cart'), '');
    });
  });

  test('a screen is an address with one part per segment', () {
    expect(screenUrl('com.example.shop', 'Product details'), 'app://com.example.shop/Product%20details');
    expect(screenUrl('com.example.shop', '/orders/[id]'), 'app://com.example.shop/orders/%5Bid%5D');
    expect(screenUrl('com.example.shop', '/'), 'app://com.example.shop/');
  });

  group('labels', () {
    test('are on one line, without data', () {
      expect(cleanText('  Add \n to   cart '), 'Add to cart');
      expect(cleanText('Write to ana@example.com'), 'Write to [email]');
      expect(cleanText('Call 9876543210 (24 hours)'), 'Call [number] (24 hours)');
    });

    test('do not contain the characters of icon fonts', () => expect(cleanText('\u{e5cd} Close \u{f0156}'), 'Close'));

    test('have at most 60 characters and no half emoji', () {
      expect(cleanText('a' * 70), 'a' * 60);
      expect(cleanText('${'a' * 59}\u{1f600}'), 'a' * 59);
      expect(cleanText('${'a' * 58}\u{1f600}'), '${'a' * 58}\u{1f600}');
    });
  });

  group('properties', () {
    test('become something JSON knows', () {
      final props = jsonProps({
        'when': DateTime.utc(2026, 1, 2),
        'cup': _Cup.small,
        'ratio': double.nan,
        'set': {1, 2.5},
        'map': {3: 'three'},
        'other': Uri.parse('https://shop.example'),
        'nothing': null,
      });
      expect(props, {
        'when': '2026-01-02T00:00:00.000Z',
        'cup': 'small',
        'ratio': null,
        'set': [1, 2.5],
        'map': {'3': 'three'},
        'other': 'https://shop.example',
        'nothing': null,
      });
      expect(jsonProps(null), isEmpty);
    });

    test('that contain themselves come to an end', () {
      final loop = <Object?>[];
      loop.add(loop);
      expect(jsonEncode(jsonProps({'loop': loop})).length, lessThan(100));
    });
  });
}
