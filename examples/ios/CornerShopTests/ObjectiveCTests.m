#import <UIKit/UIKit.h>
#import <XCTest/XCTest.h>

@import InsightFlow;

/// The SDK as Objective-C sees it.
@interface ObjectiveCTests : XCTestCase
@end

@implementation ObjectiveCTests

/// Compiled, but not run: it would start tracking in the app around these tests.
- (void)testEveryCallCompiles {
    dispatch_block_t calls = ^{
        InsightFlowOptions *options = [InsightFlowOptions new];
        options.captureClicks = YES;
        options.sampleRate = 0.5;
        [InsightFlow start];
        [InsightFlow startWithOptions:options];
        [InsightFlow startWithProjectId:@"if_example" apiHost:@"https://insightflow.example.com"];
        [InsightFlow startWithProjectId:@"if_example" apiHost:@"https://insightflow.example.com" options:options];
        [InsightFlow screen:@"Order"];
        [InsightFlow screen:@"Order" properties:@{@"paid": @YES}];
        [InsightFlow track:@"checkout_started"];
        [InsightFlow track:@"checkout_started" properties:@{@"items": @3}];
        [InsightFlow identify:@"user-42"];
        [InsightFlow identify:@"user-42" traits:@{@"plan": @"pro"}];
        NSError *error = [NSError errorWithDomain:@"Shop" code:7 userInfo:nil];
        [InsightFlow captureError:error];
        [InsightFlow captureError:error properties:@{@"cart": @7}];
        [InsightFlow setConsent:YES];
        [InsightFlow flush];
        [InsightFlow reset];
    };
    XCTAssertNotNil(calls);
    XCTAssertEqualObjects(InsightFlow.sdkVersion, @"0.1.0");
}

- (void)testMarkedViews {
    UIView *view = [UIView new];
    view.insightFlowMasked = YES;
    XCTAssertTrue(view.insightFlowMasked);
    XCTAssertFalse(view.insightFlowBlocked);
    view.insightFlowBlocked = YES;
    view.insightFlowMasked = NO;
    XCTAssertTrue(view.insightFlowBlocked);
    XCTAssertFalse(view.insightFlowMasked);
}

@end
