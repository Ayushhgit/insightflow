#import "Account.h"

@import InsightFlow;

@implementation Account

+ (void)signIn {
    [InsightFlow identify:@"user-42" traits:@{@"plan": @"pro"}];
}

@end
